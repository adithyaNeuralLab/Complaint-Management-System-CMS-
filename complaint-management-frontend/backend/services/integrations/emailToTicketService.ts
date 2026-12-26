import crypto from "crypto";
import { Complaint, InboundEmailMessage, User } from "../../models";
import { generateNextComplaintId, nowIso, todayDate } from "../complaintHelpers";
import { analyzeSentiment, classifyComplaint } from "../../utils/nlpEngine";
import { dispatchWebhookEvent } from "./outboundWebhookService";

export interface RawInboundEmail {
  messageId?: string;
  inReplyTo?: string;
  references?: string[] | string;
  from: string;
  fromName?: string;
  to?: string;
  subject: string;
  text?: string;
  html?: string;
  headers?: Record<string, string>;
  source?: "webhook" | "imap";
}

function stripHtmlTags(html: string): string {
  return String(html || "")
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripQuotedEmailReply(text: string): string {
  const lines = String(text || "").split(/\r?\n/);
  const cleaned: string[] = [];
  for (const line of lines) {
    if (/^On .+wrote:\s*$/i.test(line.trim())) break;
    if (/^-{3,}\s*Original Message\s*-{3,}$/i.test(line.trim())) break;
    if (line.trim().startsWith(">")) continue;
    cleaned.push(line);
  }
  const result = cleaned.join("\n").trim();
  return result || String(text || "").trim();
}

function parseEmailAddress(rawFrom: string, fallbackName?: string): { email: string; name: string } {
  const m = String(rawFrom || "").match(/^"?([^"<]+)"?\s*<([^>]+)>$/);
  if (m) {
    return { name: m[1].trim(), email: m[2].trim().toLowerCase() };
  }
  const email = String(rawFrom || "").trim().toLowerCase();
  return { name: fallbackName?.trim() || email.split("@")[0] || "Email Reporter", email };
}

function normalizeReferences(refs?: string[] | string): string[] {
  if (!refs) return [];
  if (Array.isArray(refs)) return refs.map((r) => r.trim()).filter(Boolean);
  return refs
    .split(/\s+/)
    .map((r) => r.trim())
    .filter(Boolean);
}

function isAutoReplyOrBounce(email: string, subject: string, headers: Record<string, string>): boolean {
  const lowerEmail = email.toLowerCase();
  if (
    lowerEmail.startsWith("mailer-daemon@") ||
    lowerEmail.startsWith("postmaster@") ||
    lowerEmail.startsWith("noreply@") ||
    lowerEmail.startsWith("no-reply@")
  ) {
    return true;
  }
  const lowerHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    lowerHeaders[k.toLowerCase()] = String(v || "").toLowerCase();
  }
  const autoSubmitted = lowerHeaders["auto-submitted"] || "";
  if (autoSubmitted && autoSubmitted !== "no") return true;
  if (lowerHeaders["x-auto-response-suppress"]) return true;
  if (/^(auto:|automatic reply:|out of office:|delivery status notification)/i.test(subject.trim())) {
    return true;
  }
  return false;
}

export function extractTicketIdFromEmail(subject: string, inReplyTo: string, references: string[]): string | null {
  const candidates = [subject, inReplyTo, ...references].join(" ");
  const m = candidates.match(/\[?(C\d{3,6}|CMP-\d{4}-\d{3,6}|SOS-\d{4}-\d{3,6})\]?/i);
  return m ? m[1].toUpperCase() : null;
}

export async function processInboundEmailToTicket(raw: RawInboundEmail) {
  const emailId = `EML-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
  const messageId =
    raw.messageId?.trim() || `<${crypto.randomBytes(8).toString("hex")}@inbound.campus.edu>`;
  const inReplyTo = raw.inReplyTo?.trim() || "";
  const references = normalizeReferences(raw.references);
  const headers = raw.headers || {};
  const { email: fromEmail, name: fromName } = parseEmailAddress(raw.from, raw.fromName);
  const bodyPlain = stripQuotedEmailReply(raw.text || stripHtmlTags(raw.html || ""));

  // 1. Duplicate Message-ID guard
  const existingMsg = await InboundEmailMessage.findOne({ messageId }).lean();
  if (existingMsg) {
    return {
      emailId: existingMsg.emailId,
      messageId,
      action: "duplicate_message" as const,
      matchedComplaintId: existingMsg.matchedComplaintId,
      message: "Message-ID already processed; ignored duplicate delivery.",
    };
  }

  // 2. Auto-reply / bounce loop prevention
  if (isAutoReplyOrBounce(fromEmail, raw.subject, headers)) {
    const logged = await InboundEmailMessage.create({
      emailId,
      messageId,
      inReplyTo,
      references,
      fromEmail,
      fromName,
      toEmail: raw.to || "support@campus.edu",
      subject: raw.subject,
      bodyText: bodyPlain.slice(0, 1000),
      matchedComplaintId: "",
      action: "ignored_auto_reply",
      source: raw.source || "webhook",
      receivedAt: nowIso(),
    });
    return {
      emailId: logged.emailId,
      messageId,
      action: "ignored_auto_reply" as const,
      matchedComplaintId: "",
      message: "Auto-reply / bounce detected and suppressed to prevent email loops.",
    };
  }

  // 3. Thread detection: ticket ID in Subject/headers OR previous Message-ID in In-Reply-To/References
  let matchedTicketId = extractTicketIdFromEmail(raw.subject, inReplyTo, references);
  if (!matchedTicketId && (inReplyTo || references.length > 0)) {
    const parentIds = [inReplyTo, ...references].filter(Boolean);
    const prior = await InboundEmailMessage.findOne({
      messageId: { $in: parentIds },
      matchedComplaintId: { $ne: "" },
    })
      .sort({ receivedAt: -1 })
      .lean();
    if (prior?.matchedComplaintId) {
      matchedTicketId = prior.matchedComplaintId;
    }
  }

  const matchedUser = await User.findOne({ email: fromEmail }).lean();

  if (matchedTicketId) {
    const existingComplaint = await Complaint.findOne({ complaint_id: matchedTicketId });
    if (existingComplaint) {
      const replyBody = bodyPlain || raw.subject;
      existingComplaint.comments.push({
        author: matchedUser?.name || fromName,
        author_email: fromEmail,
        role: matchedUser?.role || "Student",
        message: `[Email Reply] ${replyBody}`,
        visibility: "public",
        created_at: nowIso(),
      });
      existingComplaint.history.push({
        action: "Email Reply Threaded",
        status: existingComplaint.status,
        note: `Inbound email (${messageId}) from ${fromEmail}`,
        actor: matchedUser?.name || fromName,
        timestamp: nowIso(),
      });
      await existingComplaint.save();

      const logged = await InboundEmailMessage.create({
        emailId,
        messageId,
        inReplyTo,
        references,
        fromEmail,
        fromName: matchedUser?.name || fromName,
        toEmail: raw.to || "support@campus.edu",
        subject: raw.subject,
        bodyText: replyBody.slice(0, 2000),
        matchedComplaintId: existingComplaint.complaint_id,
        action: "threaded_reply",
        source: raw.source || "webhook",
        receivedAt: nowIso(),
      });

      await dispatchWebhookEvent("email.inbound.processed", {
        complaint_id: existingComplaint.complaint_id,
        action: "threaded_reply",
        from: fromEmail,
      });

      return {
        emailId: logged.emailId,
        messageId,
        action: "threaded_reply" as const,
        matchedComplaintId: existingComplaint.complaint_id,
        commentCount: existingComplaint.comments.length,
        message: `Threaded email reply onto existing ticket ${existingComplaint.complaint_id}.`,
      };
    }
  }

  // 4. Create new complaint ticket
  const fullText = `${raw.subject}. ${bodyPlain}`.trim();
  const nlp = classifyComplaint(fullText);
  const sentiment = analyzeSentiment(fullText);
  const complaintId = await generateNextComplaintId();

  const created = await Complaint.create({
    complaint_id: complaintId,
    student_name: matchedUser?.name || fromName,
    student_id: matchedUser?.studentOrStaffId || `EMAIL-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
    student_email: fromEmail,
    reporter_role: matchedUser?.role || "Student",
    category: nlp.suggestedCategory || "Other",
    department: nlp.suggestedDepartment || "General Administration",
    campus_zone: nlp.suggestedZone || "Academic Block",
    priority: nlp.priority || "Medium",
    urgency: nlp.urgency,
    severity: nlp.severity,
    impact: nlp.impact,
    priority_score: nlp.priority_score,
    description: `[Subject: ${raw.subject}]\n${bodyPlain || raw.subject}`,
    location: "Submitted via Email-to-Ticket",
    status: "Pending",
    date_submitted: todayDate(),
    assigned_to: nlp.suggestedAssignee || "Pending Coordinator Assignment",
    sla_due_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
    sentiment: {
      label: sentiment.label,
      score: sentiment.score,
      frustrationLevel: sentiment.frustrationLevel,
      emotionIndicators: sentiment.emotionIndicators,
    },
    history: [
      {
        action: "Created from Inbound Email",
        status: "Pending",
        note: `Message-ID ${messageId} from ${fromEmail}`,
        actor: matchedUser?.name || fromName,
        timestamp: nowIso(),
      },
    ],
  });

  const logged = await InboundEmailMessage.create({
    emailId,
    messageId,
    inReplyTo,
    references,
    fromEmail,
    fromName: matchedUser?.name || fromName,
    toEmail: raw.to || "support@campus.edu",
    subject: raw.subject,
    bodyText: bodyPlain.slice(0, 2000),
    matchedComplaintId: created.complaint_id,
    action: "created_ticket",
    source: raw.source || "webhook",
    receivedAt: nowIso(),
  });

  await dispatchWebhookEvent("complaint.created", {
    complaint_id: created.complaint_id,
    category: created.category,
    priority: created.priority,
    source: `email:${raw.source || "webhook"}`,
  });

  return {
    emailId: logged.emailId,
    messageId,
    action: "created_ticket" as const,
    matchedComplaintId: created.complaint_id,
    category: created.category,
    priority: created.priority,
    message: `Created ticket ${created.complaint_id} from inbound email.`,
  };
}

export async function syncImapMailboxBatch(input: {
  host?: string;
  port?: number;
  mailbox?: string;
  messages?: RawInboundEmail[];
}) {
  const host = input.host || process.env.IMAP_HOST || "imap.campus.example.edu";
  const mailbox = input.mailbox || process.env.IMAP_MAILBOX || "INBOX";
  const batch = input.messages || [];
  const results = [];

  for (const msg of batch) {
    const res = await processInboundEmailToTicket({
      ...msg,
      source: "imap",
    });
    results.push(res);
  }

  return {
    host,
    port: input.port || Number(process.env.IMAP_PORT || 993),
    mailbox,
    mode: process.env.IMAP_LIVE_POLL === "true" ? "live_imap" : "webhook_and_sandbox_imap",
    processedCount: results.length,
    results,
  };
}
