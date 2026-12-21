import express, { type Request, type Response } from "express";
import { Complaint, NotificationLog, SystemConfig, User } from "../models";
import { getSystemConfig, requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  anonymousReplySchema,
  anonymousSubmitSchema,
  anonymousTokenParamsSchema,
  runSurveyRemindersSchema,
  updatePrivacySchema,
  updateSurveyTemplatesSchema,
  youSaidWeDidQuerySchema,
  type AnonymousReplyDto,
  type AnonymousSubmitDto,
  type RunSurveyRemindersDto,
  type UpdatePrivacyDto,
  type UpdateSurveyTemplatesDto,
  type YouSaidWeDidQueryDto,
} from "../schemas/feedbackSchemas";
import {
  generateNextComplaintId,
  nowIso,
  pickBalancedAssignee,
  redactComplaintForViewer,
  todayDate,
} from "../services/complaintHelpers";
import { computeWorkingSlaDueDate } from "../services/slaService";
import { sanitizeCommentMarkdown } from "../services/collab";
import {
  buildYouSaidWeDidFeed,
  computeScorecardsAndRecognition,
  DEFAULT_SURVEY_TEMPLATES,
  encryptAnonymousContact,
  generateAnonymousTrackingToken,
  generateCaptchaChallenge,
  hashTrackingToken,
  runSurveyReminderSweep,
  verifyCaptchaChallenge,
} from "../services/feedback";
import {
  analyzeSentiment,
  classifyComplaint,
  computePriorityTier,
} from "../utils/nlpEngine";
import { broadcastEvent, dispatchMultiChannelNotification } from "../utils/notifications";
import { AuthError, NotFoundError, ValidationError } from "../utils/errors";
import {
  authenticateOptional,
  createRateLimiter,
  requireAuth,
  requireRoles,
} from "../utils/security";

const router = express.Router();

const anonymousSubmitLimiter = createRateLimiter({
  windowMs: 60_000,
  max: Math.max(3, Number(process.env.ANON_SUBMIT_RATE_LIMIT_MAX || 10)),
});

// ===============================
// 1. CONFIGURABLE CSAT/NPS SURVEY TEMPLATES & REMINDERS
// ===============================

router.get("/survey-templates", requireDatabase, async (_req: Request, res: Response) => {
  const config = await getSystemConfig();
  const merged = {
    ...DEFAULT_SURVEY_TEMPLATES,
    ...config.surveyTemplatesByCategory,
  };
  res.json({
    reopenWindowDays: config.reopenWindowDays ?? 14,
    surveyReminderAfterHours: config.surveyReminderAfterHours ?? 24,
    templates: merged,
  });
});

router.put(
  "/survey-templates",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  validate(updateSurveyTemplatesSchema),
  async (req: Request, res: Response) => {
    const body = req.body as UpdateSurveyTemplatesDto;
    const setFields: Record<string, unknown> = {};
    if (body.reopenWindowDays !== undefined) setFields.reopenWindowDays = body.reopenWindowDays;
    if (body.surveyReminderAfterHours !== undefined) {
      setFields.surveyReminderAfterHours = body.surveyReminderAfterHours;
    }
    if (body.surveyTemplatesByCategory !== undefined) {
      setFields.surveyTemplatesByCategory = body.surveyTemplatesByCategory;
    }

    const updated = await SystemConfig.findOneAndUpdate(
      { key: "default" },
      { $set: setFields },
      { returnDocument: "after", upsert: true }
    ).lean();

    res.json({
      reopenWindowDays: updated?.reopenWindowDays ?? 14,
      surveyReminderAfterHours: updated?.surveyReminderAfterHours ?? 24,
      templates: {
        ...DEFAULT_SURVEY_TEMPLATES,
        ...updated?.surveyTemplatesByCategory,
      },
    });
  }
);

router.post(
  "/survey-reminders/run",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  validate(runSurveyRemindersSchema),
  async (req: Request, res: Response) => {
    const { afterHours } = req.body as RunSurveyRemindersDto;
    const result = await runSurveyReminderSweep({ afterHours });
    res.json(result);
  }
);

// ===============================
// 2. TRULY ANONYMOUS COMPLAINTS (ZERO-LOGIN + CAPTCHA + ENCRYPTED CONTACT)
// ===============================

router.get("/anonymous/captcha", (_req: Request, res: Response) => {
  res.json(generateCaptchaChallenge());
});

router.post(
  "/anonymous/submit",
  anonymousSubmitLimiter,
  requireDatabase,
  validate(anonymousSubmitSchema),
  async (req: Request, res: Response) => {
    const body = req.body as AnonymousSubmitDto;

    // Verify single-use HMAC-signed CAPTCHA challenge
    const captchaCheck = verifyCaptchaChallenge(body.captchaToken, body.captchaAnswer);
    if (!captchaCheck.valid) {
      throw new ValidationError(captchaCheck.reason || "CAPTCHA verification failed");
    }

    const config = await getSystemConfig();
    const aiClass = classifyComplaint(body.description, body.category);
    const category = body.category || aiClass.suggestedCategory || "Other";
    const sentiment = analyzeSentiment(body.description);
    const matrix = computePriorityTier(
      body.urgency ?? (sentiment.frustrationLevel >= 70 ? 4 : 3),
      body.severity ?? 3,
      body.impact ?? 3
    );

    const complaintId = await generateNextComplaintId();
    const { plainToken, tokenHash } = generateAnonymousTrackingToken();
    const encryptedContact = body.optionalContact
      ? encryptAnonymousContact(body.optionalContact)
      : "";

    const assignment = await pickBalancedAssignee(category, config);
    const slaHours =
      config.slaHoursByPriority?.[matrix.priority] ||
      (matrix.priority === "High" ? 24 : matrix.priority === "Low" ? 120 : 72);
    const now = new Date();
    const slaDueAt = computeWorkingSlaDueDate(
      now,
      slaHours,
      config.workingDays || ["Mon", "Tue", "Wed", "Thu", "Fri"],
      config.holidays || []
    );

    const created = await Complaint.create({
      complaint_id: complaintId,
      // Store only an opaque non-identifying short prefix in tracking_token; full auth is SHA-256 hash
      tracking_token: `ANON-PROTECTED-${complaintId}`,
      reporter_user_id: "",
      reporter_role: "Student",
      is_anonymous: true,
      is_truly_anonymous: true,
      anon_alias: "Anonymous Citizen",
      anonymous_token_hash: tokenHash,
      anonymous_contact_encrypted: encryptedContact,
      is_confidential: Boolean(body.is_confidential),
      student_name: "Anonymous Citizen",
      student_id: "UNRECOVERABLE",
      student_email: "",
      student_phone: "",
      category,
      department: assignment.department,
      campus_zone: body.campus_zone || "Main Campus",
      location: body.location,
      description: body.description,
      urgency: matrix.urgency,
      severity: matrix.severity,
      impact: matrix.impact,
      priority_score: matrix.priority_score,
      priority: matrix.priority,
      status: "Pending",
      assigned_to: assignment.assigned_to,
      assigned_user_email: assignment.assigned_user_email,
      date_submitted: todayDate(),
      sla_hours: slaHours,
      sla_due_at: slaDueAt,
      ai_classification: {
        suggestedCategory: aiClass.suggestedCategory,
        confidence: aiClass.confidence,
        keywords: aiClass.keywords,
      },
      sentiment,
      history: [
        {
          action: "Anonymous Report Submitted (Zero-Login)",
          status: "Pending",
          note: "Submitted without login via CAPTCHA-protected anonymous channel. Reporter identity is unrecoverable.",
          actor: "Anonymous Citizen",
          timestamp: nowIso(),
        },
      ],
      comments: [],
    });

    await dispatchMultiChannelNotification({
      NotificationLog,
      SystemConfig,
      event: "ANONYMOUS_COMPLAINT_CREATED",
      ticketId: created.complaint_id,
      subject: `New Anonymous Report: ${created.complaint_id} (${created.category})`,
      message: `A zero-login anonymous ${created.category} report was filed at ${created.location} (${created.priority} priority).`,
      recipientEmail: assignment.assigned_user_email || "coord@campus.edu",
      recipientRole: "Department Coordinator",
    });

    const safeComplaint = redactComplaintForViewer(created.toObject(), null);
    broadcastEvent("complaint_created", safeComplaint);

    // Return plaintext one-time tracking token ONLY ONCE on creation
    res.status(201).json({
      complaint_id: created.complaint_id,
      oneTimeTrackingToken: plainToken,
      encryptedContactStored: Boolean(encryptedContact),
      warning:
        "Save this one-time tracking token securely. It is hashed with SHA-256 and cannot be recovered if lost.",
      complaint: safeComplaint,
    });
  }
);

router.get(
  "/anonymous/track/:token",
  requireDatabase,
  validate(anonymousTokenParamsSchema),
  async (req: Request, res: Response) => {
    const tokenHash = hashTrackingToken(String(req.params.token));
    const ticket = await Complaint.findOne({ anonymous_token_hash: tokenHash }).lean();
    if (!ticket) {
      throw new NotFoundError("No anonymous report matches this tracking token");
    }
    res.json({
      complaint: redactComplaintForViewer(ticket, null),
      encryptedContactConfigured: Boolean(ticket.anonymous_contact_encrypted),
    });
  }
);

router.post(
  "/anonymous/reply/:token",
  anonymousSubmitLimiter,
  requireDatabase,
  validate(anonymousReplySchema),
  async (req: Request, res: Response) => {
    const tokenHash = hashTrackingToken(String(req.params.token));
    const { message } = req.body as AnonymousReplyDto;
    const cleanMsg = sanitizeCommentMarkdown(message).slice(0, 2000);
    if (!cleanMsg) throw new ValidationError("Reply cannot be empty");

    const ts = nowIso();
    const updated = await Complaint.findOneAndUpdate(
      { anonymous_token_hash: tokenHash },
      {
        $push: {
          comments: {
            author: "Anonymous Reporter",
            role: "Student",
            message: cleanMsg,
            visibility: "public",
            created_at: ts,
          },
          history: {
            action: "Anonymous Follow-up Added",
            status: "",
            note: "Anonymous reporter posted a follow-up via one-time tracking token.",
            actor: "Anonymous Reporter",
            timestamp: ts,
          },
        },
      },
      { returnDocument: "after" }
    );
    if (!updated) {
      throw new NotFoundError("No anonymous report matches this tracking token");
    }

    const safe = redactComplaintForViewer(updated.toObject(), null);
    broadcastEvent("complaint_updated", safe);
    res.status(201).json({ complaint: safe });
  }
);

// ===============================
// 3. SCORECARDS, RECOGNITION, PRIVACY OPT-IN & "YOU SAID, WE DID"
// ===============================

router.get(
  "/scorecards",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator", "Super Administrator"),
  async (_req: Request, res: Response) => {
    const [complaints, users] = await Promise.all([
      Complaint.find({ is_archived: { $ne: true } }).lean(),
      User.find({}).lean(),
    ]);
    const report = computeScorecardsAndRecognition(complaints, users);
    res.json(report);
  }
);

router.get(
  "/recognition",
  requireDatabase,
  authenticateOptional,
  async (req: Request, res: Response) => {
    const [complaints, users] = await Promise.all([
      Complaint.find({ is_archived: { $ne: true } }).lean(),
      User.find({}).lean(),
    ]);
    const report = computeScorecardsAndRecognition(complaints, users);

    let myPrivacy = { leaderboardOptIn: true, campusHeroOptIn: true };
    if (req.user?.sub) {
      const me = users.find((u) => String(u._id) === req.user!.sub);
      if (me?.privacyPreferences) {
        myPrivacy = {
          leaderboardOptIn: me.privacyPreferences.leaderboardOptIn !== false,
          campusHeroOptIn: me.privacyPreferences.campusHeroOptIn !== false,
        };
      }
    }

    // Strip officer email from public recognition response
    const publicLeaderboard = report.optInLeaderboard.map((o) => ({
      officerName: o.officerName,
      role: o.role,
      department: o.department,
      resolvedCount: o.resolvedCount,
      avgResolutionHours: o.avgResolutionHours,
      avgCsat: o.avgCsat,
      npsScore: o.npsScore,
      reopenRatePct: o.reopenRatePct,
      slaCompliancePct: o.slaCompliancePct,
      compositeScore: o.compositeScore,
      badges: o.badges,
    }));

    res.json({
      leaderboard: publicLeaderboard,
      campusHeroes: report.campusHeroes,
      overallMetrics: report.overallMetrics,
      myPrivacy,
    });
  }
);

router.put(
  "/privacy",
  requireDatabase,
  requireAuth,
  validate(updatePrivacySchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const patch = req.body as UpdatePrivacyDto;
    const user = await User.findById(req.user.sub);
    if (!user) throw new NotFoundError("User not found");

    const current = {
      leaderboardOptIn: user.privacyPreferences?.leaderboardOptIn !== false,
      campusHeroOptIn: user.privacyPreferences?.campusHeroOptIn !== false,
    };
    const next = {
      leaderboardOptIn: patch.leaderboardOptIn ?? current.leaderboardOptIn,
      campusHeroOptIn: patch.campusHeroOptIn ?? current.campusHeroOptIn,
    };
    user.privacyPreferences = next;
    await user.save();

    res.json({ privacyPreferences: next });
  }
);

router.get(
  "/you-said-we-did",
  requireDatabase,
  validate(youSaidWeDidQuerySchema),
  async (req: Request, res: Response) => {
    const { category, limit } = req.query as YouSaidWeDidQueryDto;
    const complaints = await Complaint.find({
      status: "Resolved",
      is_archived: { $ne: true },
      is_confidential: { $ne: true },
    }).lean();
    const feed = buildYouSaidWeDidFeed(complaints, { category, limit });
    res.json(feed);
  }
);

export default router;
