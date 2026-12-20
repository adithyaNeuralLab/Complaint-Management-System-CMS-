import { z } from "zod";
import { ALLOWED_REACTION_EMOJIS } from "../services/collab/collabService";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

export const ticketCollabParamsSchema = {
  params: z.object({
    complaint_id: z.string().trim().min(1).max(40),
  }),
};

export const commentCollabParamsSchema = {
  params: z.object({
    complaint_id: z.string().trim().min(1).max(40),
    comment_id: z.string().trim().regex(objectIdRegex, "Invalid comment ID"),
  }),
};

export const editCommentSchema = {
  params: commentCollabParamsSchema.params,
  body: z.object({
    message: z
      .string({ required_error: "Updated comment message is required" })
      .trim()
      .min(1, "Updated comment message is required")
      .max(2000, "Comment must be at most 2000 characters"),
  }),
};

export const toggleReactionSchema = {
  params: commentCollabParamsSchema.params,
  body: z.object({
    emoji: z.enum(ALLOWED_REACTION_EMOJIS, {
      errorMap: () => ({
        message: `Emoji must be one of: ${ALLOWED_REACTION_EMOJIS.join(" ")}`,
      }),
    }),
  }),
};

export const markThreadReadSchema = {
  params: ticketCollabParamsSchema.params,
  body: z.object({
    lastCommentId: z.string().trim().max(40).optional(),
  }),
};

export const watchTicketSchema = {
  params: ticketCollabParamsSchema.params,
  body: z.object({
    notifyOn: z.enum(["all", "status_only", "mentions_only"]).default("all"),
  }),
};

export const createCannedResponseSchema = {
  body: z.object({
    shortcut: z
      .string()
      .trim()
      .transform((s) => s.replace(/^\/+/, "").toLowerCase())
      .refine((s) => /^[a-z0-9_-]{2,32}$/.test(s), "Shortcut must be 2–32 lowercase letters, numbers, - or _"),
    title: z.string().trim().min(2).max(120),
    category: z.string().trim().max(80).optional(),
    visibility: z.enum(["public", "internal"]).default("public"),
    body: z.string().trim().min(3).max(2000),
  }),
};

export const updateCannedResponseSchema = {
  params: z.object({
    shortcut: z.string().trim().min(2).max(40),
  }),
  body: z.object({
    title: z.string().trim().min(2).max(120).optional(),
    category: z.string().trim().max(80).optional(),
    visibility: z.enum(["public", "internal"]).optional(),
    body: z.string().trim().min(3).max(2000).optional(),
  }),
};

export const shortcutParamsSchema = {
  params: z.object({
    shortcut: z.string().trim().min(2).max(40),
  }),
};

export type EditCommentDto = z.infer<typeof editCommentSchema.body>;
export type ToggleReactionDto = z.infer<typeof toggleReactionSchema.body>;
export type MarkThreadReadDto = z.infer<typeof markThreadReadSchema.body>;
export type WatchTicketDto = z.infer<typeof watchTicketSchema.body>;
export type CreateCannedResponseDto = z.infer<typeof createCannedResponseSchema.body>;
export type UpdateCannedResponseDto = z.infer<typeof updateCannedResponseSchema.body>;
