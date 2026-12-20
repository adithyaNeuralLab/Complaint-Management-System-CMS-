import {
  CannedResponse,
  NotificationLog,
  User,
  type ICannedResponse,
  type IComment,
  type IComplaint,
  type IWatcher,
  type Role,
} from "../../models";
import { logger } from "../../utils/logger";
import { emitToUserRoom } from "./socketHub";

export const ALLOWED_REACTION_EMOJIS = ["👍", "✅", "👀", "🙏", "🔥", "❤️"] as const;

export const STAFF_ROLE_LIST: Role[] = [
  "Department Coordinator",
  "HOD",
  "Administrator",
  "Super Administrator",
];

export const STAFF_ROLES = new Set<string>(STAFF_ROLE_LIST);

export const DEFAULT_CANNED_RESPONSES: ICannedResponse[] = [
  {
    shortcut: "ack",
    title: "Acknowledge & SLA Timeline",
    category: "General",
    visibility: "public",
    body: "Hello **{{studentName}}**, thank you for reporting **{{ticketId}}**. Our team has reviewed your ticket and assigned a specialist under our working-day SLA policy.",
    createdBy: "System",
    usageCount: 0,
  },
  {
    shortcut: "closing",
    title: "Resolution & Closing Note",
    category: "General",
    visibility: "public",
    body: "Hi **{{studentName}}**, corrective work for **{{ticketId}}** is complete. Please confirm everything is working smoothly and share your feedback in the satisfaction survey.",
    createdBy: "System",
    usageCount: 0,
  },
  {
    shortcut: "need-info",
    title: "Request Additional Details",
    category: "General",
    visibility: "public",
    body: "Hi **{{studentName}}**, could you share the exact room/wing number or a quick photo for **{{ticketId}}** so our technician can bring the right parts?",
    createdBy: "System",
    usageCount: 0,
  },
  {
    shortcut: "onsite",
    title: "Technician Dispatched On-Site",
    category: "Maintenance",
    visibility: "public",
    body: "Update on **{{ticketId}}**: A field technician has been dispatched to **{{location}}** and is currently inspecting the issue.",
    createdBy: "System",
    usageCount: 0,
  },
  {
    shortcut: "escalated",
    title: "Internal Escalation Handoff",
    category: "Escalation",
    visibility: "internal",
    body: "**Internal Handoff ({{ticketId}}):** Escalating to HOD/Admin review due to SLA urgency and multi-department dependency. Please advise on vendor approval.",
    createdBy: "System",
    usageCount: 0,
  },
  {
    shortcut: "resolved-verify",
    title: "Internal QA Verification Checklist",
    category: "Quality",
    visibility: "internal",
    body: "**Internal QA Note:** Verified fix on-site, uploaded photo evidence, and confirmed safety clearance before marking **{{ticketId}}** Resolved.",
    createdBy: "System",
    usageCount: 0,
  },
];

export async function ensureDefaultCannedResponses(): Promise<void> {
  for (const item of DEFAULT_CANNED_RESPONSES) {
    const exists = await CannedResponse.findOne({ shortcut: item.shortcut }).lean();
    if (!exists) {
      await CannedResponse.create(item);
    }
  }
}

/**
 * Strips executable HTML tags, event handlers, and javascript: URIs while preserving
 * safe Markdown syntax (**bold**, *italic*, `code`, [label](https://...), lists, quotes).
 */
export function sanitizeCommentMarkdown(raw: string): string {
  return String(raw || "")
    .replace(/<\s*(script|iframe|object|embed|style|svg|form)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|iframe|object|embed|style|svg|form)[^>]*\/?>/gi, "")
    .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/data\s*:\s*text\/html/gi, "")
    .trim();
}

export interface MentionableUser {
  id: string;
  name: string;
  email: string;
  role: string;
  department: string;
  handle: string;
}

export function buildUserHandle(name: string, email: string): string {
  const emailPrefix = String(email || "").split("@")[0] || "";
  if (emailPrefix) return emailPrefix.toLowerCase().replace(/[^a-z0-9._-]/g, "");
  return String(name || "staff")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.|\.$/g, "");
}

export async function getMentionableStaffDirectory(): Promise<MentionableUser[]> {
  const staff = await User.find(
    { role: { $in: STAFF_ROLE_LIST } },
    { name: 1, email: 1, role: 1, department: 1 }
  ).lean();

  return staff.map((u) => ({
    id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    department: u.department,
    handle: buildUserHandle(u.name, u.email),
  }));
}

export function extractMentionedStaff(
  message: string,
  directory: MentionableUser[]
): MentionableUser[] {
  const tokens = new Set<string>();
  const regex = /@([a-zA-Z0-9._-]+(?:@[a-zA-Z0-9.-]+)?)/g;
  let match: RegExpExecArray | null = regex.exec(message);
  while (match !== null) {
    tokens.add(match[1].toLowerCase());
    match = regex.exec(message);
  }
  if (tokens.size === 0) return [];

  const matched: MentionableUser[] = [];
  const seen = new Set<string>();
  for (const person of directory) {
    const firstName = person.name.split(/\s+/)[0]?.toLowerCase() || "";
    const hit =
      tokens.has(person.handle.toLowerCase()) ||
      tokens.has(person.email.toLowerCase()) ||
      (firstName.length >= 3 && tokens.has(firstName));
    if (hit && !seen.has(person.email.toLowerCase())) {
      seen.add(person.email.toLowerCase());
      matched.push(person);
    }
  }
  return matched;
}

export interface NotifyCollabParams {
  complaint: Pick<IComplaint, "complaint_id" | "category" | "status" | "watchers">;
  actorUserId: string;
  actorName: string;
  trigger: "comment" | "status_change";
  comment?: Pick<IComment, "message" | "visibility">;
  mentionedStaff?: MentionableUser[];
}

export async function notifyWatchersAndMentions({
  complaint,
  actorUserId,
  actorName,
  trigger,
  comment,
  mentionedStaff = [],
}: NotifyCollabParams): Promise<number> {
  const isInternalNote = comment?.visibility === "internal";
  const mentionedEmails = new Set(mentionedStaff.map((m) => m.email.toLowerCase()));
  const notifiedUsers = new Set<string>();

  const targets: Array<{
    userId: string;
    email: string;
    role: string;
    reason: string;
  }> = [];

  // 1. Direct @mentions (staff directory)
  for (const person of mentionedStaff) {
    if (person.id === actorUserId) continue;
    notifiedUsers.add(person.email.toLowerCase());
    targets.push({
      userId: person.id,
      email: person.email,
      role: person.role,
      reason: `mentioned you in ${complaint.complaint_id}`,
    });
  }

  // 2. Ticket Watchers (respecting notifyOn rule & internal note privacy)
  const watchers: IWatcher[] = Array.isArray(complaint.watchers) ? complaint.watchers : [];
  for (const w of watchers) {
    if (w.userId === actorUserId) continue;
    const emailLower = w.email.toLowerCase();
    if (notifiedUsers.has(emailLower)) continue;
    if (isInternalNote && !STAFF_ROLES.has(w.role)) continue;

    const shouldNotify =
      w.notifyOn === "all" ||
      (w.notifyOn === "status_only" && trigger === "status_change") ||
      (w.notifyOn === "mentions_only" && mentionedEmails.has(emailLower));

    if (shouldNotify) {
      notifiedUsers.add(emailLower);
      targets.push({
        userId: w.userId,
        email: w.email,
        role: w.role,
        reason:
          trigger === "status_change"
            ? `updated status on watched ticket ${complaint.complaint_id} (${complaint.status})`
            : `posted a ${isInternalNote ? "internal note" : "reply"} on watched ticket ${complaint.complaint_id}`,
      });
    }
  }

  for (const target of targets) {
    const subject = `[${complaint.complaint_id}] ${actorName} ${target.reason}`;
    const preview = comment?.message
      ? comment.message.slice(0, 180)
      : `Ticket ${complaint.complaint_id} (${complaint.category}) is now ${complaint.status}.`;

    await NotificationLog.create({
      recipientRole: target.role,
      recipientEmail: target.email,
      recipientPhone: "",
      channel: "In-App",
      event: trigger === "status_change" ? "WATCHER_STATUS_UPDATE" : "COLLAB_MENTION_OR_WATCH",
      ticketId: complaint.complaint_id,
      subject,
      message: preview,
      status: "Delivered",
      read: false,
    }).catch((err) => {
      logger.warn({ err, ticketId: complaint.complaint_id }, "Failed persisting collab notification");
    });

    emitToUserRoom(target.userId, "collab:notification", {
      ticketId: complaint.complaint_id,
      subject,
      message: preview,
      trigger,
      ts: new Date().toISOString(),
    });
  }

  return targets.length;
}
