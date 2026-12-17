import { z } from "zod";

export const classifySchema = {
  body: z.object({
    description: z.string().max(5000).default(""),
    location: z.string().max(200).optional().default(""),
  }),
};

export const sentimentSchema = {
  body: z.object({
    text: z.string().max(5000).optional(),
    description: z.string().max(5000).optional(),
  }),
};

export const inspectMediaSchema = {
  body: z.object({
    filename: z.string().max(260).optional(),
    mimeType: z.string().max(160).optional(),
    visualHints: z.string().max(1000).optional(),
    description: z.string().max(5000).optional(),
  }),
};

export const translateSchema = {
  body: z.object({
    text: z.string().max(5000).default(""),
    targetLang: z.enum(["en", "kn", "hi", "ta"]).optional().default("kn"),
  }),
};

export const chatbotSchema = {
  body: z.object({
    message: z.string().max(2000).default(""),
    sessionId: z.string().trim().max(80).optional(),
    stream: z.boolean().optional().default(false),
    resetSession: z.boolean().optional().default(false),
  }),
};

export const suggestReplySchema = {
  body: z.object({
    complaintId: z.string().trim().max(64).optional(),
    category: z.string().trim().max(80).optional().default("General"),
    description: z.string().trim().min(5, "Complaint description is required").max(5000),
    status: z.string().trim().max(40).optional().default("In Progress"),
    priority: z.string().trim().max(20).optional().default("Medium"),
    studentName: z.string().trim().max(120).optional().default("Student"),
    officerNote: z.string().trim().max(1000).optional().default(""),
    tone: z.enum(["empathetic", "formal", "concise"]).optional().default("empathetic"),
  }),
};

export type ClassifyDto = z.infer<typeof classifySchema.body>;
export type SentimentDto = z.infer<typeof sentimentSchema.body>;
export type InspectMediaDto = z.infer<typeof inspectMediaSchema.body>;
export type TranslateDto = z.infer<typeof translateSchema.body>;
export type ChatbotDto = z.infer<typeof chatbotSchema.body>;
export type SuggestReplyDto = z.infer<typeof suggestReplySchema.body>;
