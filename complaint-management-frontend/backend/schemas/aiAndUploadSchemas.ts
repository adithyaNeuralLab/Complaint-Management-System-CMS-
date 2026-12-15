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
  }),
};

export type ClassifyDto = z.infer<typeof classifySchema.body>;
export type SentimentDto = z.infer<typeof sentimentSchema.body>;
export type InspectMediaDto = z.infer<typeof inspectMediaSchema.body>;
export type TranslateDto = z.infer<typeof translateSchema.body>;
export type ChatbotDto = z.infer<typeof chatbotSchema.body>;
