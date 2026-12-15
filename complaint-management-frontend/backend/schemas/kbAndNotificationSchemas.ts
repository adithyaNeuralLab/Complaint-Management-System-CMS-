import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

export const listKbQuerySchema = {
  query: z.object({
    category: z.string().trim().max(80).optional(),
    q: z.string().trim().max(200).optional(),
  }),
};

export const createKbSchema = {
  body: z.object({
    title: z
      .string({ required_error: "Title and summary are required" })
      .trim()
      .min(1, "Title is required")
      .max(200),
    title_kn: z.string().trim().max(200).optional(),
    category: z.string().trim().max(80).optional(),
    tags: z.union([z.array(z.string().trim().max(60)).max(20), z.string().max(500)]).optional(),
    summary: z
      .string({ required_error: "Title and summary are required" })
      .trim()
      .min(1, "Summary is required")
      .max(2000),
    summary_kn: z.string().trim().max(2000).optional(),
    steps: z.union([z.array(z.string().trim().max(500)).max(30), z.string().max(4000)]).optional(),
  }),
};

export const kbIdParamsSchema = {
  params: z.object({
    id: z.string().trim().regex(objectIdRegex, "Invalid article ID"),
  }),
};

export const testNotificationSchema = {
  body: z.object({
    channel: z.string().trim().max(40).optional(),
    recipient: z.string().trim().max(254).optional(),
  }),
};

export type ListKbQueryDto = z.infer<typeof listKbQuerySchema.query>;
export type CreateKbDto = z.infer<typeof createKbSchema.body>;
export type TestNotificationDto = z.infer<typeof testNotificationSchema.body>;
