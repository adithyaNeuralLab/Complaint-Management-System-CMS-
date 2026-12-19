import {
  Complaint,
  NotificationTemplate,
  User,
  type DigestMode,
  type IComplaint,
  type IUser,
  type NotificationLocale,
} from "../../models";
import { buildAtRiskQueue } from "../triage/slaPredictor";
import { logger } from "../../utils/logger";
import { enqueueTemplatedNotification } from "./dispatcher";
import { mergeNotificationPreferences } from "./preferences";
import { DEFAULT_NOTIFICATION_TEMPLATES, renderTemplate } from "./templateEngine";
import type { DigestPreviewItem, DigestSummary } from "./types";

const OFFICER_ROLES = new Set([
  "Department Coordinator",
  "HOD",
  "Administrator",
  "Super Administrator",
]);

function escapeHtml(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderHtmlSection(heading: string, items: DigestPreviewItem[], badgeColor: string): string {
  if (items.length === 0) return "";
  const rows = items
    .slice(0, 8)
    .map(
      (item) =>
        `<tr>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:600;">${escapeHtml(item.complaint_id)}</td>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(item.category)} · ${escapeHtml(item.location)}</td>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;"><span style="color:${badgeColor};font-weight:600;">${escapeHtml(item.status)}</span></td>
          <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(item.priority)}${
            typeof item.breachProbability === "number"
              ? ` (${Math.round(item.breachProbability * 100)}% risk)`
              : ""
          }</td>
        </tr>`
    )
    .join("");
  return `<h3 style="margin:16px 0 8px;font-size:14px;color:${badgeColor};">${escapeHtml(heading)} (${items.length})</h3>
  <table style="width:100%;border-collapse:collapse;font-size:13px;">
    <thead><tr style="background:#f8fafc;text-align:left;">
      <th style="padding:6px 8px;">Ticket</th><th style="padding:6px 8px;">Issue</th><th style="padding:6px 8px;">Status</th><th style="padding:6px 8px;">Priority</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderTextSection(heading: string, items: DigestPreviewItem[]): string {
  if (items.length === 0) return "";
  const lines = items
    .slice(0, 8)
    .map(
      (i) =>
        `  - [${i.complaint_id}] ${i.category} (${i.location}) · ${i.status} · ${i.priority}${
          typeof i.breachProbability === "number" ? ` (${Math.round(i.breachProbability * 100)}% risk)` : ""
        }`
    );
  return `${heading} (${items.length}):\n${lines.join("\n")}`;
}

export async function buildUserDigestPreview(
  user: Pick<IUser, "name" | "email" | "role" | "department" | "notificationPreferences">,
  complaints: IComplaint[],
  frequency: Exclude<DigestMode, "instant"> = "daily",
  now = new Date()
): Promise<DigestSummary> {
  const prefs = mergeNotificationPreferences(user.notificationPreferences, undefined, user.role);
  const language: NotificationLocale = prefs.language || "en";
  const isOfficer = OFFICER_ROLES.has(user.role);
  const frequencyLabel = frequency === "weekly" ? "Weekly" : "Daily";

  const pendingItems: DigestPreviewItem[] = [];
  const atRiskItems: DigestPreviewItem[] = [];
  const overdueItems: DigestPreviewItem[] = [];
  const recentUpdates: DigestPreviewItem[] = [];

  if (isOfficer) {
    const relevant = complaints.filter((c) => {
      if (c.is_archived || c.status === "Resolved") return false;
      if (user.role === "Administrator" || user.role === "Super Administrator") return true;
      const assignedMatch =
        c.assigned_user_email?.toLowerCase() === user.email.toLowerCase() ||
        c.assigned_to.toLowerCase().includes(user.name.toLowerCase());
      const deptMatch = user.department && c.department.toLowerCase() === user.department.toLowerCase();
      return assignedMatch || deptMatch;
    });

    for (const c of relevant) {
      const item: DigestPreviewItem = {
        complaint_id: c.complaint_id,
        category: c.category,
        location: c.location,
        priority: c.priority,
        status: c.status,
        sla_due_at: c.sla_due_at,
      };
      const dueMs = c.sla_due_at ? new Date(c.sla_due_at).getTime() : Number.POSITIVE_INFINITY;
      if (c.is_overdue || dueMs < now.getTime()) {
        overdueItems.push(item);
      } else {
        pendingItems.push(item);
      }
    }

    const atRisk = buildAtRiskQueue({
      complaints: relevant,
      horizonHours: frequency === "weekly" ? 48 : 12,
      minProbability: 0.45,
      nowMs: now.getTime(),
    });
    const byId = new Map(relevant.map((c) => [c.complaint_id, c]));
    for (const entry of atRisk.queue) {
      const ticket = byId.get(entry.complaint_id);
      atRiskItems.push({
        complaint_id: entry.complaint_id,
        category: entry.category,
        location: ticket?.location || "Campus",
        priority: entry.priority,
        status: entry.status,
        sla_due_at: entry.sla_due_at,
        breachProbability: entry.breachProbability,
      });
    }
  } else {
    const windowHours = frequency === "weekly" ? 24 * 7 : 24 * 2;
    const cutoffMs = now.getTime() - windowHours * 3_600_000;
    const ownTickets = complaints.filter(
      (c) =>
        !c.is_archived &&
        (c.student_email?.toLowerCase() === user.email.toLowerCase() ||
          c.student_name?.toLowerCase() === user.name.toLowerCase())
    );
    for (const c of ownTickets) {
      const lastHistory = c.history?.[c.history.length - 1];
      const updatedMs = lastHistory?.timestamp ? new Date(lastHistory.timestamp).getTime() : now.getTime();
      if (updatedMs >= cutoffMs || c.status !== "Resolved") {
        recentUpdates.push({
          complaint_id: c.complaint_id,
          category: c.category,
          location: c.location,
          priority: c.priority,
          status: c.status,
          updatedAt: lastHistory?.timestamp || c.date_submitted,
        });
      }
    }
  }

  const digestHtmlBlock = isOfficer
    ? [
        renderHtmlSection("Overdue / SLA Breached", overdueItems, "#b91c1c"),
        renderHtmlSection("At-Risk (Predicted SLA Breach)", atRiskItems, "#b45309"),
        renderHtmlSection("Pending & In-Progress", pendingItems, "#1d4ed8"),
      ]
        .filter(Boolean)
        .join("") || "<p>All assigned tickets are currently resolved or within SLA.</p>"
    : renderHtmlSection("Your Complaint Status Updates", recentUpdates, "#1d4ed8") ||
      "<p>No open complaint status updates during this window.</p>";

  const digestTextBlock = isOfficer
    ? [
        renderTextSection("Overdue / SLA Breached", overdueItems),
        renderTextSection("At-Risk (Predicted SLA Breach)", atRiskItems),
        renderTextSection("Pending & In-Progress", pendingItems),
      ]
        .filter(Boolean)
        .join("\n\n") || "All assigned tickets are resolved or within SLA."
    : renderTextSection("Your Complaint Status Updates", recentUpdates) ||
      "No complaint updates during this period.";

  const templateKey = isOfficer ? "digest_officer" : "digest_student";
  const dbTemplate = await NotificationTemplate.findOne({ templateKey }).lean().catch(() => null);
  const template =
    dbTemplate || DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.templateKey === templateKey)!;

  const rendered = renderTemplate(template, language, {
    recipientName: user.name,
    frequencyLabel,
    pendingCount: pendingItems.length,
    atRiskCount: atRiskItems.length,
    overdueCount: overdueItems.length,
    updatedCount: recentUpdates.length,
    digestHtmlBlock,
    digestTextBlock,
  });

  return {
    audience: isOfficer ? "officer" : "student",
    frequency,
    recipientName: user.name,
    recipientEmail: user.email,
    recipientRole: user.role,
    language,
    generatedAt: now.toISOString(),
    counts: {
      pending: pendingItems.length,
      atRisk: atRiskItems.length,
      overdue: overdueItems.length,
      updated: recentUpdates.length,
    },
    pendingItems,
    atRiskItems,
    overdueItems,
    recentUpdates,
    rendered,
  };
}

export interface RunDigestBatchOptions {
  dryRun?: boolean;
  includeAllUsers?: boolean;
  triggeredBy?: string;
  publicBaseUrl?: string;
  awaitCompletion?: boolean;
}

export async function runDigestBatch(
  frequency: Exclude<DigestMode, "instant">,
  options: RunDigestBatchOptions = {}
) {
  const { dryRun = false, includeAllUsers = false, publicBaseUrl, awaitCompletion = true } = options;
  const [users, complaints] = await Promise.all([
    User.find({}).lean(),
    Complaint.find({ is_archived: { $ne: true } }).lean(),
  ]);

  const eligibleUsers = users.filter((u) => {
    if (!u.email) return false;
    if (includeAllUsers) return true;
    const prefs = mergeNotificationPreferences(u.notificationPreferences, undefined, u.role);
    return prefs.digestMode === frequency;
  });

  const summaries: Array<{
    email: string;
    role: string;
    audience: "officer" | "student";
    language: NotificationLocale;
    counts: DigestSummary["counts"];
    queuedCount: number;
  }> = [];

  let totalQueued = 0;

  for (const user of eligibleUsers) {
    const digest = await buildUserDigestPreview(user, complaints, frequency);
    let queuedCount = 0;

    if (!dryRun) {
      const dispatch = await enqueueTemplatedNotification({
        eventType: "digest",
        templateKey: digest.audience === "officer" ? "digest_officer" : "digest_student",
        ticketId: `DIGEST-${frequency.toUpperCase()}`,
        recipientUserId: String(user._id),
        recipientEmail: user.email,
        recipientName: user.name,
        recipientRole: user.role,
        language: digest.language,
        channels: ["Email", "In-App"],
        variables: {
          recipientName: user.name,
          frequencyLabel: frequency === "weekly" ? "Weekly" : "Daily",
          pendingCount: digest.counts.pending,
          atRiskCount: digest.counts.atRisk,
          overdueCount: digest.counts.overdue,
          updatedCount: digest.counts.updated,
          digestHtmlBlock:
            digest.audience === "officer"
              ? [
                  renderHtmlSection("Overdue / SLA Breached", digest.overdueItems, "#b91c1c"),
                  renderHtmlSection("At-Risk (Predicted SLA Breach)", digest.atRiskItems, "#b45309"),
                  renderHtmlSection("Pending & In-Progress", digest.pendingItems, "#1d4ed8"),
                ]
                  .filter(Boolean)
                  .join("") || "<p>All assigned tickets are resolved or within SLA.</p>"
              : renderHtmlSection("Your Complaint Status Updates", digest.recentUpdates, "#1d4ed8") ||
                "<p>No open complaint updates during this window.</p>",
          digestTextBlock: digest.rendered.textBody,
        },
        publicBaseUrl,
        queueOptions: { awaitCompletion },
      });
      queuedCount = dispatch.queued.length;
      totalQueued += queuedCount;
    }

    summaries.push({
      email: user.email,
      role: user.role,
      audience: digest.audience,
      language: digest.language,
      counts: digest.counts,
      queuedCount,
    });
  }

  return {
    frequency,
    dryRun,
    eligibleUsers: eligibleUsers.length,
    totalQueued,
    triggeredBy: options.triggeredBy || "Scheduler",
    executedAt: new Date().toISOString(),
    recipients: summaries,
  };
}

let digestInterval: ReturnType<typeof setInterval> | null = null;
let lastDailyDateKey = "";
let lastWeeklyKey = "";

export function startDigestScheduler(): void {
  if (digestInterval || process.env.DISABLE_DIGEST_SCHEDULER === "true") return;
  const dailyHourUtc = Number(process.env.DIGEST_DAILY_HOUR_UTC ?? 3); // 08:30 IST
  digestInterval = setInterval(() => {
    const now = new Date();
    const dateKey = now.toISOString().slice(0, 10);
    if (now.getUTCHours() === dailyHourUtc && lastDailyDateKey !== dateKey) {
      lastDailyDateKey = dateKey;
      void runDigestBatch("daily", { triggeredBy: "Daily Scheduler", awaitCompletion: false }).catch(
        (err) => logger.error({ err }, "Scheduled daily digest failed")
      );
      if (now.getUTCDay() === 1 && lastWeeklyKey !== dateKey) {
        lastWeeklyKey = dateKey;
        void runDigestBatch("weekly", { triggeredBy: "Weekly Scheduler", awaitCompletion: false }).catch(
          (err) => logger.error({ err }, "Scheduled weekly digest failed")
        );
      }
    }
  }, 15 * 60_000);
  if (typeof digestInterval.unref === "function") digestInterval.unref();
}

export function stopDigestScheduler(): void {
  if (digestInterval) {
    clearInterval(digestInterval);
    digestInterval = null;
  }
}
