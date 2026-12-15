const { z } = require("zod");

const classifySchema = {
  body: z.object({
    description: z.string().max(5000).default(""),
    location: z.string().max(200).optional().default(""),
  }),
};

const sentimentSchema = {
  body: z.object({
    text: z.string().max(5000).optional(),
    description: z.string().max(5000).optional(),
  }),
};

const inspectMediaSchema = {
  body: z.object({
    filename: z.string().max(260).optional(),
    mimeType: z.string().max(160).optional(),
    visualHints: z.string().max(1000).optional(),
    description: z.string().max(5000).optional(),
  }),
};

const translateSchema = {
  body: z.object({
    text: z.string().max(5000).default(""),
    targetLang: z.enum(["en", "kn", "hi", "ta"]).optional().default("kn"),
  }),
};

const chatbotSchema = {
  body: z.object({
    message: z.string().max(2000).default(""),
  }),
};

module.exports = {
  classifySchema,
  sentimentSchema,
  inspectMediaSchema,
  translateSchema,
  chatbotSchema,
};
