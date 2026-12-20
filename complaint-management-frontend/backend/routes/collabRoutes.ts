import express, { type Request, type Response } from "express";
import { CannedResponse, Complaint } from "../models";
import { requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  commentCollabParamsSchema,
  createCannedResponseSchema,
  editCommentSchema,
  markThreadReadSchema,
  shortcutParamsSchema,
  ticketCollabParamsSchema,
  toggleReactionSchema,
  updateCannedResponseSchema,
  watchTicketSchema,
  type CreateCannedResponseDto,
  type EditCommentDto,
  type MarkThreadReadDto,
  type ToggleReactionDto,
  type UpdateCannedResponseDto,
  type WatchTicketDto,
} from "../schemas/collabSchemas";
import {
  canViewerAccessConfidential,
  isPrivilegeStaff,
  nowIso,
  redactComplaintForViewer,
} from "../services/complaintHelpers";
import {
  emitToTicketRoom,
  ensureDefaultCannedResponses,
  extractMentionedStaff,
  getMentionableStaffDirectory,
  getTicketPresence,
  notifyWatchersAndMentions,
  sanitizeCommentMarkdown,
} from "../services/collab";
import { AuthError, ConflictError, ForbiddenError, NotFoundError } from "../utils/errors";
import { requireAuth, requireRoles } from "../utils/security";

const router = express.Router();

// ===============================
// 1. LIVE PRESENCE (REST FALLBACK FOR SSE CLIENTS)
// ===============================

router.get(
  "/tickets/:complaint_id/presence",
  requireDatabase,
  requireAuth,
  validate(ticketCollabParamsSchema),
  async (req: Request, res: Response) => {
    const complaintId = String(req.params.complaint_id);
    const ticket = await Complaint.findOne({ complaint_id: complaintId }).lean();
    if (!ticket) throw new NotFoundError("Complaint not found");
    if (!canViewerAccessConfidential(ticket, req.user)) {
      throw new ForbiddenError("Forbidden: confidential ticket access denied");
    }
    res.json(getTicketPresence(complaintId));
  }
);

// ===============================
// 2. EDIT & DELETE COMMENTS WITH AUDIT HISTORY
// ===============================

router.patch(
  "/tickets/:complaint_id/comments/:comment_id",
  requireDatabase,
  requireAuth,
  validate(editCommentSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const complaintId = String(req.params.complaint_id);
    const commentId = String(req.params.comment_id);
    const { message } = req.body as EditCommentDto;

    const complaint = await Complaint.findOne({ complaint_id: complaintId });
    if (!complaint) throw new NotFoundError("Complaint not found");
    if (!canViewerAccessConfidential(complaint, req.user)) {
      throw new ForbiddenError("Forbidden: confidential ticket access denied");
    }

    const comment = complaint.comments.find((c) => String(c._id) === commentId);
    if (!comment) throw new NotFoundError("Comment not found");
    if (comment.is_deleted) throw new ForbiddenError("Deleted comments cannot be edited");

    const isAdmin = ["Administrator", "Super Administrator"].includes(req.user.role);
    const isAuthor =
      (comment.author_id && comment.author_id === req.user.sub) ||
      (comment.author_email &&
        comment.author_email.toLowerCase() === req.user.email.toLowerCase()) ||
      comment.author === req.user.name;

    if (!isAuthor && !isAdmin) {
      throw new ForbiddenError("Forbidden: only the comment author or an admin can edit this comment");
    }

    const sanitized = sanitizeCommentMarkdown(message);
    const ts = nowIso();
    const history = Array.isArray(comment.edit_history) ? comment.edit_history : [];
    history.push({
      previousMessage: comment.message,
      editedBy: req.user.name,
      editedAt: ts,
    });

    const directory = await getMentionableStaffDirectory();
    const mentioned = extractMentionedStaff(sanitized, directory);

    comment.message = sanitized;
    comment.mentions = mentioned.map((m) => m.email);
    comment.edited_at = ts;
    comment.edit_history = history;

    await complaint.save();

    const isInternal = comment.visibility === "internal";
    emitToTicketRoom(
      complaintId,
      "comment:updated",
      {
        ticketId: complaintId,
        commentId,
        comment: {
          _id: comment._id,
          author: comment.author,
          role: comment.role,
          message: comment.message,
          visibility: comment.visibility,
          mentions: comment.mentions,
          edited_at: comment.edited_at,
          edit_history: comment.edit_history,
          reactions: comment.reactions,
          read_by: comment.read_by,
          attachments: comment.attachments,
          created_at: comment.created_at,
        },
      },
      { staffOnly: isInternal }
    );

    if (mentioned.length > 0) {
      await notifyWatchersAndMentions({
        complaint,
        actorUserId: req.user.sub,
        actorName: req.user.name,
        trigger: "comment",
        comment,
        mentionedStaff: mentioned,
      });
    }

    res.json(redactComplaintForViewer(complaint.toObject(), req.user));
  }
);

router.delete(
  "/tickets/:complaint_id/comments/:comment_id",
  requireDatabase,
  requireAuth,
  validate(commentCollabParamsSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const complaintId = String(req.params.complaint_id);
    const commentId = String(req.params.comment_id);

    const complaint = await Complaint.findOne({ complaint_id: complaintId });
    if (!complaint) throw new NotFoundError("Complaint not found");
    if (!canViewerAccessConfidential(complaint, req.user)) {
      throw new ForbiddenError("Forbidden: confidential ticket access denied");
    }

    const comment = complaint.comments.find((c) => String(c._id) === commentId);
    if (!comment) throw new NotFoundError("Comment not found");

    const isAdmin = ["Administrator", "Super Administrator"].includes(req.user.role);
    const isAuthor =
      (comment.author_id && comment.author_id === req.user.sub) ||
      (comment.author_email &&
        comment.author_email.toLowerCase() === req.user.email.toLowerCase()) ||
      comment.author === req.user.name;

    if (!isAuthor && !isAdmin) {
      throw new ForbiddenError("Forbidden: only the comment author or an admin can delete this comment");
    }

    const ts = nowIso();
    const history = Array.isArray(comment.edit_history) ? comment.edit_history : [];
    if (!comment.is_deleted) {
      history.push({
        previousMessage: comment.message,
        editedBy: `${req.user.name} (deleted)`,
        editedAt: ts,
      });
    }

    comment.is_deleted = true;
    comment.deleted_by = req.user.name;
    comment.deleted_at = ts;
    comment.message = "[Comment deleted]";
    comment.edit_history = history;

    await complaint.save();

    emitToTicketRoom(
      complaintId,
      "comment:deleted",
      {
        ticketId: complaintId,
        commentId,
        deletedBy: req.user.name,
        deletedAt: ts,
      },
      { staffOnly: comment.visibility === "internal" }
    );

    res.json(redactComplaintForViewer(complaint.toObject(), req.user));
  }
);

// ===============================
// 3. EMOJI REACTIONS
// ===============================

router.post(
  "/tickets/:complaint_id/comments/:comment_id/reactions",
  requireDatabase,
  requireAuth,
  validate(toggleReactionSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const complaintId = String(req.params.complaint_id);
    const commentId = String(req.params.comment_id);
    const { emoji } = req.body as ToggleReactionDto;

    const complaint = await Complaint.findOne({ complaint_id: complaintId });
    if (!complaint) throw new NotFoundError("Complaint not found");
    if (!canViewerAccessConfidential(complaint, req.user)) {
      throw new ForbiddenError("Forbidden: confidential ticket access denied");
    }

    const comment = complaint.comments.find((c) => String(c._id) === commentId);
    if (!comment) throw new NotFoundError("Comment not found");
    if (comment.visibility === "internal" && !isPrivilegeStaff(req.user)) {
      throw new ForbiddenError("Forbidden: cannot react to an internal staff note");
    }

    const reactions = Array.isArray(comment.reactions) ? comment.reactions : [];
    const existingGroup = reactions.find((r) => r.emoji === emoji);
    if (existingGroup) {
      const idx = existingGroup.users.findIndex((u) => u.userId === req.user!.sub);
      if (idx >= 0) {
        existingGroup.users.splice(idx, 1);
      } else {
        existingGroup.users.push({ userId: req.user.sub, name: req.user.name });
      }
      if (existingGroup.users.length === 0) {
        const gIdx = reactions.indexOf(existingGroup);
        if (gIdx >= 0) reactions.splice(gIdx, 1);
      }
    } else {
      reactions.push({
        emoji,
        users: [{ userId: req.user.sub, name: req.user.name }],
      });
    }

    comment.reactions = reactions;
    await complaint.save();

    emitToTicketRoom(
      complaintId,
      "comment:reacted",
      {
        ticketId: complaintId,
        commentId,
        reactions: comment.reactions,
      },
      { staffOnly: comment.visibility === "internal" }
    );

    res.json({
      ticketId: complaintId,
      commentId,
      reactions: comment.reactions,
    });
  }
);

// ===============================
// 4. READ RECEIPTS
// ===============================

router.post(
  "/tickets/:complaint_id/read",
  requireDatabase,
  requireAuth,
  validate(markThreadReadSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const complaintId = String(req.params.complaint_id);
    const { lastCommentId } = req.body as MarkThreadReadDto;

    const complaint = await Complaint.findOne({ complaint_id: complaintId });
    if (!complaint) throw new NotFoundError("Complaint not found");
    if (!canViewerAccessConfidential(complaint, req.user)) {
      throw new ForbiddenError("Forbidden: confidential ticket access denied");
    }

    const ts = nowIso();
    const isStaff = isPrivilegeStaff(req.user);

    // Record per-comment read receipts on visible comments
    for (const c of complaint.comments) {
      if (c.visibility === "internal" && !isStaff) continue;
      const list = Array.isArray(c.read_by) ? c.read_by : [];
      const existing = list.find((r) => r.userId === req.user!.sub);
      if (!existing) {
        list.push({ userId: req.user.sub, name: req.user.name, readAt: ts });
        c.read_by = list;
      }
    }

    // Update thread-level read receipt
    const receipts = Array.isArray(complaint.thread_read_receipts)
      ? complaint.thread_read_receipts
      : [];
    const existingReceipt = receipts.find((r) => r.userId === req.user!.sub);
    const effectiveLastId =
      lastCommentId ||
      (complaint.comments.length > 0
        ? String(complaint.comments[complaint.comments.length - 1]._id || "")
        : "");

    if (existingReceipt) {
      existingReceipt.lastReadAt = ts;
      existingReceipt.lastCommentId = effectiveLastId;
    } else {
      receipts.push({
        userId: req.user.sub,
        name: req.user.name,
        role: req.user.role,
        lastReadAt: ts,
        lastCommentId: effectiveLastId,
      });
    }
    complaint.thread_read_receipts = receipts;
    await complaint.save();

    emitToTicketRoom(complaintId, "thread:read", {
      ticketId: complaintId,
      userId: req.user.sub,
      name: req.user.name,
      role: req.user.role,
      lastReadAt: ts,
      lastCommentId: effectiveLastId,
      receipts: complaint.thread_read_receipts,
    });

    res.json({
      ticketId: complaintId,
      receipts: complaint.thread_read_receipts,
    });
  }
);

// ===============================
// 5. COLLABORATIVE TICKET WATCHERS (FOLLOW / UNFOLLOW + RULES)
// ===============================

router.get(
  "/tickets/:complaint_id/watchers",
  requireDatabase,
  requireAuth,
  validate(ticketCollabParamsSchema),
  async (req: Request, res: Response) => {
    const complaintId = String(req.params.complaint_id);
    const complaint = await Complaint.findOne({ complaint_id: complaintId }).lean();
    if (!complaint) throw new NotFoundError("Complaint not found");
    if (!canViewerAccessConfidential(complaint, req.user)) {
      throw new ForbiddenError("Forbidden: confidential ticket access denied");
    }
    res.json({
      ticketId: complaintId,
      watchers: complaint.watchers || [],
    });
  }
);

router.post(
  "/tickets/:complaint_id/watch",
  requireDatabase,
  requireAuth,
  validate(watchTicketSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const complaintId = String(req.params.complaint_id);
    const { notifyOn } = req.body as WatchTicketDto;

    const complaint = await Complaint.findOne({ complaint_id: complaintId });
    if (!complaint) throw new NotFoundError("Complaint not found");
    if (!canViewerAccessConfidential(complaint, req.user)) {
      throw new ForbiddenError("Forbidden: confidential ticket access denied");
    }

    const watchers = Array.isArray(complaint.watchers) ? complaint.watchers : [];
    const existing = watchers.find((w) => w.userId === req.user!.sub);
    if (existing) {
      existing.notifyOn = notifyOn;
    } else {
      watchers.push({
        userId: req.user.sub,
        email: req.user.email,
        name: req.user.name,
        role: req.user.role,
        notifyOn,
        addedAt: nowIso(),
      });
    }
    complaint.watchers = watchers;
    await complaint.save();

    emitToTicketRoom(complaintId, "watchers:updated", {
      ticketId: complaintId,
      watchers: complaint.watchers,
    });

    res.json({
      ticketId: complaintId,
      watching: true,
      notifyOn,
      watchers: complaint.watchers,
    });
  }
);

router.delete(
  "/tickets/:complaint_id/watch",
  requireDatabase,
  requireAuth,
  validate(ticketCollabParamsSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const complaintId = String(req.params.complaint_id);

    const complaint = await Complaint.findOne({ complaint_id: complaintId });
    if (!complaint) throw new NotFoundError("Complaint not found");
    if (!canViewerAccessConfidential(complaint, req.user)) {
      throw new ForbiddenError("Forbidden: confidential ticket access denied");
    }

    complaint.watchers = (complaint.watchers || []).filter((w) => w.userId !== req.user!.sub);
    await complaint.save();

    emitToTicketRoom(complaintId, "watchers:updated", {
      ticketId: complaintId,
      watchers: complaint.watchers,
    });

    res.json({
      ticketId: complaintId,
      watching: false,
      watchers: complaint.watchers,
    });
  }
);

// ===============================
// 6. @MENTIONS DIRECTORY & CANNED RESPONSES LIBRARY
// ===============================

router.get("/mentionables", requireDatabase, requireAuth, async (_req: Request, res: Response) => {
  const users = await getMentionableStaffDirectory();
  res.json({ users });
});

router.get(
  "/canned-responses",
  requireDatabase,
  requireAuth,
  async (req: Request, res: Response) => {
    await ensureDefaultCannedResponses();
    const isStaff = isPrivilegeStaff(req.user);
    const responses = isStaff
      ? await CannedResponse.find({}).sort({ shortcut: 1 }).lean()
      : await CannedResponse.find({ visibility: "public" }).sort({ shortcut: 1 }).lean();
    res.json({ responses });
  }
);

router.post(
  "/canned-responses",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator", "Super Administrator"),
  validate(createCannedResponseSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const body = req.body as CreateCannedResponseDto;
    const exists = await CannedResponse.findOne({ shortcut: body.shortcut }).lean();
    if (exists) {
      throw new ConflictError(`Canned response '/${body.shortcut}' already exists`);
    }
    const created = await CannedResponse.create({
      shortcut: body.shortcut,
      title: body.title,
      category: body.category || "General",
      visibility: body.visibility || "public",
      body: sanitizeCommentMarkdown(body.body),
      createdBy: req.user.name,
      usageCount: 0,
    });
    res.status(201).json({ response: created });
  }
);

router.patch(
  "/canned-responses/:shortcut",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator", "Super Administrator"),
  validate(updateCannedResponseSchema),
  async (req: Request, res: Response) => {
    const shortcut = String(req.params.shortcut).replace(/^\/+/, "").toLowerCase();
    const patch = req.body as UpdateCannedResponseDto;
    const update: Record<string, unknown> = {};
    if (patch.title !== undefined) update.title = patch.title;
    if (patch.category !== undefined) update.category = patch.category;
    if (patch.visibility !== undefined) update.visibility = patch.visibility;
    if (patch.body !== undefined) update.body = sanitizeCommentMarkdown(patch.body);

    const updated = await CannedResponse.findOneAndUpdate(
      { shortcut },
      { $set: update },
      { returnDocument: "after" }
    ).lean();
    if (!updated) throw new NotFoundError(`Canned response '/${shortcut}' not found`);
    res.json({ response: updated });
  }
);

router.delete(
  "/canned-responses/:shortcut",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  validate(shortcutParamsSchema),
  async (req: Request, res: Response) => {
    const shortcut = String(req.params.shortcut).replace(/^\/+/, "").toLowerCase();
    const deleted = await CannedResponse.findOneAndDelete({ shortcut }).lean();
    if (!deleted) throw new NotFoundError(`Canned response '/${shortcut}' not found`);
    res.json({ deleted: true, shortcut });
  }
);

export default router;
