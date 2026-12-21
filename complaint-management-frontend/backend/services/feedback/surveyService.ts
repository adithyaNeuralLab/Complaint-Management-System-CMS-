import {
  Complaint,
  NotificationLog,
  SystemConfig,
  type ISurveyQuestionConfig,
} from "../../models";
import { logger } from "../../utils/logger";
import { dispatchMultiChannelNotification } from "../../utils/notifications";

export const DEFAULT_SURVEY_TEMPLATES: Record<string, ISurveyQuestionConfig[]> = {
  Default: [
    {
      questionId: "issue_fully_fixed",
      prompt: "Was your reported issue completely resolved on the first visit?",
      type: "boolean",
    },
    {
      questionId: "comm_clarity",
      prompt: "How clear were the status updates provided by the department? (1–5)",
      type: "rating",
    },
  ],
  Hostel: [
    {
      questionId: "hostel_hygiene_restored",
      prompt: "Was the room/corridor left clean and safe after maintenance?",
      type: "boolean",
    },
    {
      questionId: "hostel_warden_support",
      prompt: "Rate the Hostel Warden / maintenance staff responsiveness (1–5)",
      type: "rating",
    },
  ],
  "IT & Wi-Fi": [
    {
      questionId: "wifi_stability",
      prompt: "Rate network speed & connection stability after the fix (1–5)",
      type: "rating",
    },
    {
      questionId: "it_followup_needed",
      prompt: "Did the issue stay resolved for at least 24 hours?",
      type: "boolean",
    },
  ],
  Classroom: [
    {
      questionId: "av_ready",
      prompt: "Is classroom AV / furniture now fully ready for lectures?",
      type: "boolean",
    },
    {
      questionId: "classroom_disruption",
      prompt: "Rate how minimal the disruption was during repair (1–5)",
      type: "rating",
    },
  ],
  Canteen: [
    {
      questionId: "canteen_quality",
      prompt: "Rate food/water hygiene improvement after resolution (1–5)",
      type: "rating",
    },
  ],
  Library: [
    {
      questionId: "library_environment",
      prompt: "Rate study environment comfort after resolution (1–5)",
      type: "rating",
    },
  ],
  Transport: [
    {
      questionId: "bus_punctuality",
      prompt: "Rate route punctuality & safety after corrective action (1–5)",
      type: "rating",
    },
  ],
  "Safety & Ethics": [
    {
      questionId: "safety_confidence",
      prompt: "How safe do you feel following the Campus Safety Cell's action? (1–5)",
      type: "rating",
    },
    {
      questionId: "confidentiality_respected",
      prompt: "Was your privacy and dignity respected throughout handling?",
      type: "boolean",
    },
  ],
};

export function getSurveyQuestionsForCategory(
  category: string,
  configured?: Record<string, ISurveyQuestionConfig[]>
): ISurveyQuestionConfig[] {
  const source = { ...DEFAULT_SURVEY_TEMPLATES, ...configured };
  return source[category] || source.Default || DEFAULT_SURVEY_TEMPLATES.Default;
}

export function computeNpsScore(npsValues: number[]): {
  npsScore: number | null;
  promoters: number;
  passives: number;
  detractors: number;
  responses: number;
} {
  const valid = npsValues.filter((n) => Number.isFinite(n) && n >= 0 && n <= 10);
  if (valid.length === 0) {
    return { npsScore: null, promoters: 0, passives: 0, detractors: 0, responses: 0 };
  }
  let promoters = 0;
  let passives = 0;
  let detractors = 0;
  for (const score of valid) {
    if (score >= 9) promoters += 1;
    else if (score >= 7) passives += 1;
    else detractors += 1;
  }
  const npsScore = Math.round(((promoters - detractors) / valid.length) * 100);
  return { npsScore, promoters, passives, detractors, responses: valid.length };
}

export interface SurveyReminderSweepResult {
  checked: number;
  remindersSent: number;
  ticketIds: string[];
  afterHours: number;
}

/**
 * Finds Resolved complaints whose CSAT/NPS survey has not been completed after `afterHours`,
 * sends a reminder notification, and stamps `survey.reminderSentAt` & `survey.reminderCount`
 * so reminders are never spammed repeatedly.
 */
export async function runSurveyReminderSweep(options: {
  afterHours?: number;
  now?: Date;
  maxReminders?: number;
} = {}): Promise<SurveyReminderSweepResult> {
  const cfg = (await SystemConfig.findOne({ key: "default" }).lean().catch(() => null)) as {
    surveyReminderAfterHours?: number;
  } | null;

  const afterHours = options.afterHours ?? cfg?.surveyReminderAfterHours ?? 24;
  const maxReminders = options.maxReminders ?? 2;
  const now = options.now ?? new Date();
  const cutoffMs = now.getTime() - afterHours * 3_600_000;

  const resolvedTickets = await Complaint.find({
    status: "Resolved",
    is_archived: { $ne: true },
    is_truly_anonymous: { $ne: true },
    student_email: { $ne: "" },
  }).lean();

  const ticketIds: string[] = [];

  for (const ticket of resolvedTickets) {
    // Skip if already completed
    if (ticket.survey?.submittedAt || typeof ticket.rating === "number") continue;

    const reminderCount = Number(ticket.survey?.reminderCount || 0);
    if (reminderCount >= maxReminders) continue;

    // Check resolution age
    const resolvedTs = ticket.resolution_date
      ? new Date(ticket.resolution_date).getTime()
      : now.getTime();
    if (Number.isFinite(resolvedTs) && resolvedTs > cutoffMs) continue;

    // Respect 24h cooldown between reminders
    if (ticket.survey?.reminderSentAt) {
      const lastRemMs = new Date(ticket.survey.reminderSentAt).getTime();
      if (Number.isFinite(lastRemMs) && now.getTime() - lastRemMs < 24 * 3_600_000) {
        continue;
      }
    }

    await dispatchMultiChannelNotification({
      NotificationLog,
      SystemConfig,
      event: "SURVEY_REMINDER",
      ticketId: ticket.complaint_id,
      subject: `Quick Feedback Requested for Ticket ${ticket.complaint_id}`,
      message: `Your ${ticket.category} ticket (${ticket.complaint_id}) was resolved. Please take 30 seconds to share your CSAT (1–5) & NPS feedback so we can keep improving campus services.`,
      recipientEmail: ticket.student_email,
      recipientPhone: ticket.student_phone || "",
      recipientRole: "Student",
    });

    await Complaint.findOneAndUpdate(
      { complaint_id: ticket.complaint_id },
      {
        $set: {
          "survey.reminderSentAt": now.toISOString(),
          "survey.reminderCount": reminderCount + 1,
        },
      }
    ).catch((err) => {
      logger.warn({ err, ticketId: ticket.complaint_id }, "Failed stamping survey reminder timestamp");
    });

    ticketIds.push(ticket.complaint_id);
  }

  return {
    checked: resolvedTickets.length,
    remindersSent: ticketIds.length,
    ticketIds,
    afterHours,
  };
}
