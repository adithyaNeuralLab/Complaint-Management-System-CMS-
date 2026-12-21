import { z } from "zod";

const surveyQuestionSchema = z.object({
  questionId: z.string().trim().min(2).max(60),
  prompt: z.string().trim().min(4).max(300),
  type: z.enum(["rating", "boolean", "text"]),
});

export const updateSurveyTemplatesSchema = {
  body: z.object({
    reopenWindowDays: z.coerce.number().int().min(1).max(90).optional(),
    surveyReminderAfterHours: z.coerce.number().int().min(1).max(336).optional(),
    surveyTemplatesByCategory: z
      .record(z.string().trim().min(1).max(80), z.array(surveyQuestionSchema).min(1).max(10))
      .optional(),
  }),
};

export const runSurveyRemindersSchema = {
  body: z.object({
    afterHours: z.coerce.number().min(0).max(720).optional(),
  }),
};

export const anonymousSubmitSchema = {
  body: z.object({
    category: z.string().trim().min(2).max(80).default("Other"),
    campus_zone: z.string().trim().max(120).optional(),
    location: z.string().trim().min(2, "Location is required").max(200),
    description: z
      .string({ required_error: "Description is required" })
      .trim()
      .min(10, "Please describe the issue in at least 10 characters")
      .max(5000),
    urgency: z.coerce.number().int().min(1).max(5).optional(),
    severity: z.coerce.number().int().min(1).max(5).optional(),
    impact: z.coerce.number().int().min(1).max(5).optional(),
    is_confidential: z.boolean().optional(),
    optionalContact: z.string().trim().max(200).optional(),
    captchaToken: z.string({ required_error: "CAPTCHA token is required" }).trim().min(10),
    captchaAnswer: z.union([z.string().trim().min(1), z.number()]),
  }),
};

export const anonymousTokenParamsSchema = {
  params: z.object({
    token: z.string().trim().min(6).max(64),
  }),
};

export const anonymousReplySchema = {
  params: anonymousTokenParamsSchema.params,
  body: z.object({
    message: z
      .string({ required_error: "Reply message is required" })
      .trim()
      .min(2, "Message must be at least 2 characters")
      .max(2000),
  }),
};

export const updatePrivacySchema = {
  body: z.object({
    leaderboardOptIn: z.boolean().optional(),
    campusHeroOptIn: z.boolean().optional(),
  }),
};

export const youSaidWeDidQuerySchema = {
  query: z.object({
    category: z.string().trim().max(80).optional(),
    limit: z.coerce.number().int().min(1).max(60).optional(),
  }),
};

export type UpdateSurveyTemplatesDto = z.infer<typeof updateSurveyTemplatesSchema.body>;
export type RunSurveyRemindersDto = z.infer<typeof runSurveyRemindersSchema.body>;
export type AnonymousSubmitDto = z.infer<typeof anonymousSubmitSchema.body>;
export type AnonymousReplyDto = z.infer<typeof anonymousReplySchema.body>;
export type UpdatePrivacyDto = z.infer<typeof updatePrivacySchema.body>;
export type YouSaidWeDidQueryDto = z.infer<typeof youSaidWeDidQuerySchema.query>;
