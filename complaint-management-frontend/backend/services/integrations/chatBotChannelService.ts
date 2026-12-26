import crypto from "crypto";
import { ChatChannelLink, Complaint, KnowledgeArticle, NotificationLog, User } from "../../models";
import type { ChatBotChannel } from "../../models/integrationsModels";
import { getSystemConfig } from "../../config/db";
import { generateNextComplaintId, nowIso, todayDate } from "../complaintHelpers";
import { buildIsolatedPrompt, generateWithFallback } from "../llm";
import {
  appendSessionTurn,
  enrichFallbackReplyWithCitations,
  formatCitationsForPrompt,
  getSessionHistory,
  searchRagContext,
} from "../rag";
import { classifyComplaint, generateChatbotReply, analyzeSentiment } from "../../utils/nlpEngine";
import { AuthError } from "../../utils/errors";
import { dispatchWebhookEvent } from "./outboundWebhookService";

export interface NormalizedChannelInbound {
  channel: ChatBotChannel;
  externalUserId: string;
  externalChatId: string;
  displayName: string;
  linkedUserEmail?: string;
  text: string;
  challenge?: string;
}

export interface ChatBotReplyResult {
  channel: ChatBotChannel;
  externalChatId: string;
  intent: "file_complaint" | "check_status" | "help" | "chatbot_qa";
  replyText: string;
  complaintId?: string;
  citations?: Array<{ sourceType: string; sourceId: string; title: string }>;
  channelPayload: Record<string, unknown>;
}

function timingSafeCompare(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr);
  const b = Buffer.from(bStr);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyChannelWebhookSignature(
  channel: ChatBotChannel,
  headers: Record<string, string | string[] | undefined>,
  rawBody: string
): boolean {
  const headerVal = (name: string): string => {
    const v = headers[name.toLowerCase()];
    return Array.isArray(v) ? v[0] || "" : String(v || "");
  };

  if (channel === "telegram") {
    const expected = process.env.TELEGRAM_WEBHOOK_SECRET || "cms-telegram-dev-secret";
    const provided = headerVal("x-telegram-bot-api-secret-token");
    if (!provided || !timingSafeCompare(provided, expected)) {
      throw new AuthError("Invalid Telegram webhook secret token");
    }
    return true;
  }

  if (channel === "slack") {
    const secret = process.env.SLACK_SIGNING_SECRET || "cms-slack-dev-secret";
    const ts = headerVal("x-slack-request-timestamp");
    const sig = headerVal("x-slack-signature");
    if (!ts || !sig) throw new AuthError("Missing Slack signature headers");
    const ageSec = Math.abs(Math.floor(Date.now() / 1000) - Number(ts));
    if (!Number.isFinite(ageSec) || ageSec > 300) {
      throw new AuthError("Slack request timestamp outside 5-minute replay window");
    }
    const expected =
      "v0=" + crypto.createHmac("sha256", secret).update(`v0:${ts}:${rawBody}`).digest("hex");
    if (!timingSafeCompare(sig, expected)) {
      throw new AuthError("Invalid Slack HMAC-SHA256 signature");
    }
    return true;
  }

  if (channel === "whatsapp") {
    const secret = process.env.WHATSAPP_APP_SECRET || "cms-whatsapp-dev-secret";
    const sig = headerVal("x-hub-signature-256");
    if (!sig) throw new AuthError("Missing WhatsApp X-Hub-Signature-256 header");
    const expected =
      "sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
    if (!timingSafeCompare(sig, expected)) {
      throw new AuthError("Invalid WhatsApp Cloud API HMAC signature");
    }
    return true;
  }

  if (channel === "teams") {
    const secret = process.env.TEAMS_BOT_SECRET || "cms-teams-dev-secret";
    const directSecret = headerVal("x-teams-webhook-secret");
    if (directSecret && timingSafeCompare(directSecret, secret)) {
      return true;
    }
    const authHeader = headerVal("authorization");
    if (authHeader.startsWith("HMAC ")) {
      const provided = authHeader.slice(5).trim();
      const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("base64");
      if (timingSafeCompare(provided, expected)) {
        return true;
      }
    }
    throw new AuthError("Invalid Microsoft Teams webhook authentication");
  }

  return false;
}

export function normalizeChannelPayload(
  channel: ChatBotChannel,
  body: Record<string, unknown>
): NormalizedChannelInbound {
  if (channel === "slack") {
    if (body.type === "url_verification" && typeof body.challenge === "string") {
      return {
        channel,
        externalUserId: "slack-verify",
        externalChatId: "slack-verify",
        displayName: "Slack Verifier",
        text: "",
        challenge: body.challenge,
      };
    }
    const ev = (body.event as Record<string, unknown> | undefined) || body;
    return {
      channel,
      externalUserId: String(ev.user || body.user_id || "slack-user"),
      externalChatId: String(ev.channel || body.channel_id || "C-GENERAL"),
      displayName: String(body.user_name || ev.username || "Slack Campus User"),
      linkedUserEmail: typeof body.user_email === "string" ? body.user_email : "",
      text: String(ev.text || body.text || "").trim(),
    };
  }

  if (channel === "telegram") {
    const msg = (body.message as Record<string, unknown> | undefined) || body;
    const from = (msg.from as Record<string, unknown> | undefined) || {};
    const chat = (msg.chat as Record<string, unknown> | undefined) || {};
    const fullName = [from.first_name, from.last_name].filter(Boolean).join(" ").trim();
    return {
      channel,
      externalUserId: String(from.id || body.externalUserId || "tg-user"),
      externalChatId: String(chat.id || from.id || body.externalChatId || "tg-chat"),
      displayName: fullName || String(from.username || body.displayName || "Telegram User"),
      linkedUserEmail: typeof body.linkedUserEmail === "string" ? body.linkedUserEmail : "",
      text: String(msg.text || body.text || "").trim(),
    };
  }

  if (channel === "teams") {
    const from = (body.from as Record<string, unknown> | undefined) || {};
    const conv = (body.conversation as Record<string, unknown> | undefined) || {};
    return {
      channel,
      externalUserId: String(from.id || body.externalUserId || "teams-user"),
      externalChatId: String(conv.id || body.externalChatId || "teams-channel"),
      displayName: String(from.name || body.displayName || "Teams User"),
      linkedUserEmail: typeof body.linkedUserEmail === "string" ? body.linkedUserEmail : "",
      text: String(body.text || "")
        .replace(/<at>[^<]*<\/at>/gi, "")
        .trim(),
    };
  }

  // WhatsApp Cloud API
  const entry = Array.isArray(body.entry) ? (body.entry[0] as Record<string, unknown>) : undefined;
  const changes = entry && Array.isArray(entry.changes)
    ? (entry.changes[0] as Record<string, unknown>)
    : undefined;
  const value = (changes?.value as Record<string, unknown> | undefined) || body;
  const waMsg = Array.isArray(value.messages)
    ? (value.messages[0] as Record<string, unknown>)
    : undefined;
  const waContact = Array.isArray(value.contacts)
    ? (value.contacts[0] as Record<string, unknown>)
    : undefined;
  const waProfile = (waContact?.profile as Record<string, unknown> | undefined) || {};
  const waTextObj = (waMsg?.text as Record<string, unknown> | undefined) || {};

  return {
    channel: "whatsapp",
    externalUserId: String(waMsg?.from || body.externalUserId || "wa-user"),
    externalChatId: String(waMsg?.from || body.externalChatId || "wa-chat"),
    displayName: String(waProfile.name || body.displayName || "WhatsApp Student"),
    linkedUserEmail: typeof body.linkedUserEmail === "string" ? body.linkedUserEmail : "",
    text: String(waTextObj.body || body.text || "").trim(),
  };
}

function formatChannelResponsePayload(
  channel: ChatBotChannel,
  chatId: string,
  replyText: string
): Record<string, unknown> {
  if (channel === "telegram") {
    return { method: "sendMessage", chat_id: chatId, text: replyText };
  }
  if (channel === "slack") {
    return { response_type: "in_channel", channel: chatId, text: replyText };
  }
  if (channel === "teams") {
    return { type: "message", text: replyText };
  }
  return {
    messaging_product: "whatsapp",
    to: chatId,
    type: "text",
    text: { body: replyText },
  };
}

export async function processInboundChatBotMessage(
  inbound: NormalizedChannelInbound
): Promise<ChatBotReplyResult> {
  const cleanText = inbound.text.trim();
  const link = await ChatChannelLink.findOneAndUpdate(
    { channel: inbound.channel, externalUserId: inbound.externalUserId },
    {
      $set: {
        externalChatId: inbound.externalChatId,
        displayName: inbound.displayName,
        ...(inbound.linkedUserEmail ? { linkedUserEmail: inbound.linkedUserEmail.toLowerCase() } : {}),
        lastInteractionAt: nowIso(),
      },
      $inc: { messageCount: 1 },
    },
    { upsert: true, new: true }
  );

  // 1. Help command
  if (/^\/?(help|menu|commands)\b/i.test(cleanText) || !cleanText) {
    const replyText =
      "Campus CMS Bot Commands:\n" +
      "• /file <description> — File a new campus complaint\n" +
      "• /status <CMP-YYYY-NNNN> — Check live ticket status & subscribe to updates\n" +
      "• Or ask any campus grievance / policy question directly!";
    return {
      channel: inbound.channel,
      externalChatId: inbound.externalChatId,
      intent: "help",
      replyText,
      channelPayload: formatChannelResponsePayload(inbound.channel, inbound.externalChatId, replyText),
    };
  }

  // 2. File complaint command (/file ... or "file complaint: ...")
  const fileMatch = cleanText.match(/^(?:\/file|file\s+complaint:?|report:?)\s+([\s\S]+)$/i);
  if (fileMatch) {
    const rawDesc = fileMatch[1].trim();
    const nlp = classifyComplaint(rawDesc);
    const sentiment = analyzeSentiment(rawDesc);
    const complaintId = await generateNextComplaintId();

    const matchedUser = link.linkedUserEmail
      ? await User.findOne({ email: link.linkedUserEmail }).lean()
      : null;

    const created = await Complaint.create({
      complaint_id: complaintId,
      student_name: matchedUser?.name || inbound.displayName,
      student_id: matchedUser?.studentOrStaffId || `${inbound.channel.toUpperCase()}-${inbound.externalUserId.slice(-6)}`,
      student_email: matchedUser?.email || link.linkedUserEmail || `${inbound.channel}.${inbound.externalUserId}@chat.campus.edu`,
      reporter_role: matchedUser?.role || "Student",
      category: nlp.suggestedCategory || "Other",
      department: nlp.suggestedDepartment || "General Administration",
      campus_zone: nlp.suggestedZone || "Academic Block",
      priority: nlp.priority || "Medium",
      urgency: nlp.urgency,
      severity: nlp.severity,
      impact: nlp.impact,
      priority_score: nlp.priority_score,
      description: rawDesc,
      location: `Submitted via ${inbound.channel.toUpperCase()} Bot`,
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
          action: `Filed via ${inbound.channel.toUpperCase()} Bot`,
          status: "Pending",
          note: `Channel chat ${inbound.externalChatId}`,
          actor: matchedUser?.name || inbound.displayName,
          timestamp: nowIso(),
        },
      ],
    });

    await ChatChannelLink.updateOne(
      { _id: link._id },
      { $addToSet: { subscribedTickets: created.complaint_id } }
    );

    await dispatchWebhookEvent("complaint.created", {
      complaint_id: created.complaint_id,
      category: created.category,
      priority: created.priority,
      status: created.status,
      source: `bot:${inbound.channel}`,
    });

    const replyText =
      `Complaint filed successfully!\n` +
      `Ticket ID: ${created.complaint_id}\n` +
      `Category: ${created.category} · Priority: ${created.priority}\n` +
      `Assigned: ${created.assigned_to}\n` +
      `You are now subscribed to status updates on ${inbound.channel.toUpperCase()}.`;

    return {
      channel: inbound.channel,
      externalChatId: inbound.externalChatId,
      intent: "file_complaint",
      complaintId: created.complaint_id,
      replyText,
      channelPayload: formatChannelResponsePayload(inbound.channel, inbound.externalChatId, replyText),
    };
  }

  // 3. Status check (/status C001 or /status CMP-...)
  const statusMatch = cleanText.match(
    /(?:\/status\s+|status\s+of\s+)?\b(C\d{3,6}|CMP-\d{4}-\d{3,6}|SOS-\d{4}-\d{3,6})\b/i
  );
  if (statusMatch) {
    const ticketId = statusMatch[1].toUpperCase();
    const ticket = await Complaint.findOne({ complaint_id: ticketId }).lean();
    if (!ticket) {
      const replyText = `Ticket ${ticketId} was not found. Double-check the ID or send '/file <details>' to create a new ticket.`;
      return {
        channel: inbound.channel,
        externalChatId: inbound.externalChatId,
        intent: "check_status",
        complaintId: ticketId,
        replyText,
        channelPayload: formatChannelResponsePayload(inbound.channel, inbound.externalChatId, replyText),
      };
    }

    await ChatChannelLink.updateOne(
      { _id: link._id },
      { $addToSet: { subscribedTickets: ticket.complaint_id } }
    );

    const replyText =
      `Ticket ${ticket.complaint_id} (${ticket.category})\n` +
      `Status: ${ticket.status} · Priority: ${ticket.priority}\n` +
      `Assigned To: ${ticket.assigned_to || "Unassigned"}\n` +
      `SLA Due: ${ticket.sla_due_at ? ticket.sla_due_at.slice(0, 16).replace("T", " ") : "N/A"}\n` +
      `You will receive updates here whenever the status changes.`;

    return {
      channel: inbound.channel,
      externalChatId: inbound.externalChatId,
      intent: "check_status",
      complaintId: ticket.complaint_id,
      replyText,
      channelPayload: formatChannelResponsePayload(inbound.channel, inbound.externalChatId, replyText),
    };
  }

  // 4. General Q&A -> Reuse existing RAG + LLM + nlpEngine chatbot service!
  const sessionId = `bot-${inbound.channel}-${inbound.externalUserId}`;
  const cfg = await getSystemConfig();
  const allowExternalAi = Boolean(cfg.aiSettings?.allowExternalAi);
  const [kbArticles, citations] = await Promise.all([
    KnowledgeArticle.find({}, { title: 1, category: 1, tags: 1, summary: 1, steps: 1 })
      .limit(20)
      .lean(),
    searchRagContext(cleanText, { topK: 3, allowExternalAi }),
  ]);

  const history = getSessionHistory(sessionId);
  const isolated = buildIsolatedPrompt({
    rolePolicy:
      "Assist students, faculty, and staff via campus chat channels with grievance filing, status lookups, and institutional policies.",
    retrievedContext: formatCitationsForPrompt(citations),
    userQuery: cleanText,
  });

  const completion = await generateWithFallback({
    messages: [...history, { role: "user", content: isolated.userPrompt }],
    systemPrompt: isolated.systemPrompt,
    allowExternalAi,
    piiMaskingEnabled: true,
    fallbackFn: () => {
      const base = generateChatbotReply({
        message: cleanText,
        complaints: [],
        kbArticles,
        classifyFn: classifyComplaint,
      });
      return enrichFallbackReplyWithCitations(base.reply, citations);
    },
  });

  appendSessionTurn(sessionId, "user", cleanText);
  appendSessionTurn(sessionId, "assistant", completion.text);

  return {
    channel: inbound.channel,
    externalChatId: inbound.externalChatId,
    intent: "chatbot_qa",
    replyText: completion.text,
    citations: citations.map((c) => ({
      sourceType: c.sourceType,
      sourceId: c.sourceId,
      title: c.title,
    })),
    channelPayload: formatChannelResponsePayload(
      inbound.channel,
      inbound.externalChatId,
      completion.text
    ),
  };
}

export async function pushTicketUpdateToSubscribedBots(
  complaintId: string,
  status: string,
  note: string
): Promise<number> {
  const subscribers = await ChatChannelLink.find({ subscribedTickets: complaintId }).lean();
  let notified = 0;
  for (const sub of subscribers) {
    const message = `[${sub.channel.toUpperCase()} Bot] Ticket ${complaintId} is now ${status}. ${note}`.trim();
    await NotificationLog.create({
      channel: sub.channel === "whatsapp" ? "WhatsApp" : "In-App",
      recipientRole: "Student",
      recipientEmail: sub.linkedUserEmail || `${sub.channel}:${sub.externalUserId}`,
      event: "bot_status_update",
      ticketId: complaintId,
      subject: `Bot Update: ${complaintId}`,
      message,
      status: "Sent",
      read: false,
    });
    notified += 1;
  }
  return notified;
}
