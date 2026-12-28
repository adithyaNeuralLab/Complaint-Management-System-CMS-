import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { API_BASE_URL } from "../constants/complaints.js";
import { useTicketCollaboration } from "../hooks/useTicketCollaboration.js";
import { collabApi, complaintsApi } from "../services/apiClient.js";
import { renderSafeMarkdownHtml } from "../utils/markdown.js";

const REACTION_EMOJIS = ["👍", "✅", "👀", "🙏", "🔥", "❤️"];

const DEMO_MENTIONABLES = [
  { id: "staff-1", name: "Vikram Menon (Hostel Manager)", email: "coord@campus.edu", role: "Department Coordinator", handle: "coord" },
  { id: "staff-2", name: "Suresh Babu (IT Support Desk)", email: "itcoord@campus.edu", role: "Department Coordinator", handle: "itcoord" },
  { id: "staff-3", name: "Prof. Raghavendra Kulkarni", email: "hod@campus.edu", role: "HOD", handle: "hod" },
  { id: "staff-4", name: "Adithya M (System Admin)", email: "admin@campus.edu", role: "Administrator", handle: "admin" },
];

const DEMO_CANNED_RESPONSES = [
  {
    shortcut: "ack",
    title: "Acknowledge & SLA Timeline",
    visibility: "public",
    body: "Hello **{{studentName}}**, thank you for reporting **{{ticketId}}**. Our team has reviewed your ticket under our working-day SLA policy.",
  },
  {
    shortcut: "closing",
    title: "Resolution & Closing Note",
    visibility: "public",
    body: "Hi **{{studentName}}**, corrective work for **{{ticketId}}** is complete. Please confirm everything is working smoothly.",
  },
  {
    shortcut: "need-info",
    title: "Request Additional Details",
    visibility: "public",
    body: "Hi **{{studentName}}**, could you share the exact room/wing or a photo for **{{ticketId}}**?",
  },
  {
    shortcut: "escalated",
    title: "Internal Escalation Handoff",
    visibility: "internal",
    body: "**Internal Handoff ({{ticketId}}):** Escalating to HOD/Admin review due to SLA urgency.",
  },
];

function applyCannedVars(body, complaint) {
  return String(body || "")
    .replace(/\{\{\s*ticketId\s*\}\}/g, complaint.complaint_id || "")
    .replace(
      /\{\{\s*studentName\s*\}\}/g,
      complaint.is_anonymous ? "Student" : complaint.student_name || "Student"
    )
    .replace(/\{\{\s*location\s*\}\}/g, complaint.location || "Campus");
}

function getSafeAttachmentUrl(rawUrl, demoMode) {
  if (!/^(\/uploads\/|blob:|https?:\/\/)/i.test(String(rawUrl || ""))) return "#";
  if (rawUrl.startsWith("blob:") || rawUrl.startsWith("http")) return rawUrl;
  return demoMode ? rawUrl : `${API_BASE_URL}${rawUrl}`;
}

export function LiveTicketThread({
  complaint,
  currentUser,
  accessToken,
  demoMode,
  canManage,
  onAddComment,
  onReplaceComplaint,
  onRemoteVersionDrift,
  onToast,
  assignmentExplain,
  smartAssigning,
  onSmartAssign,
  replyTone,
  onChangeReplyTone,
  suggestingReply,
  onSuggestReply,
  replyCitations,
  externalDraft,
  onConsumeExternalDraft,
  initialViewers,
  initialTypingUsers,
}) {
  const composerId = useId();
  const [message, setMessage] = useState("");
  const [visibility, setVisibility] = useState("public");
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [posting, setPosting] = useState(false);

  // Optimistic comments, watchers, read receipts
  const [optimisticComments, setOptimisticComments] = useState(null);
  const [watchers, setWatchers] = useState(complaint.watchers || []);
  const [readReceipts, setReadReceipts] = useState(complaint.thread_read_receipts || []);

  // Inline edit & history state
  const [editingId, setEditingId] = useState(null);
  const [editingText, setEditingText] = useState("");
  const [openHistoryId, setOpenHistoryId] = useState(null);

  // Autocomplete libraries
  const [mentionables, setMentionables] = useState(DEMO_MENTIONABLES);
  const [cannedResponses, setCannedResponses] = useState(DEMO_CANNED_RESPONSES);
  const [showCannedMenu, setShowCannedMenu] = useState(false);

  // Sync when AI Suggest Reply pushes a draft into the composer
  useEffect(() => {
    if (externalDraft) {
      setMessage(externalDraft);
      onConsumeExternalDraft?.();
    }
  }, [externalDraft, onConsumeExternalDraft]);

  // Reset local optimistic mirrors when switching tickets
  const comments = optimisticComments ?? complaint.comments ?? [];

  // Load mentionables, canned responses, and send initial read receipt
  useEffect(() => {
    if (demoMode || !accessToken) return;
    let active = true;
    Promise.all([
      collabApi.getMentionables(accessToken).catch(() => null),
      collabApi.listCannedResponses(accessToken).catch(() => null),
      collabApi.markRead(accessToken, complaint.complaint_id).catch(() => null),
    ]).then(([mRes, cRes, rRes]) => {
      if (!active) return;
      if (Array.isArray(mRes?.users)) setMentionables(mRes.users);
      if (Array.isArray(cRes?.responses)) setCannedResponses(cRes.responses);
      if (Array.isArray(rRes?.receipts)) setReadReceipts(rRes.receipts);
    });
    return () => {
      active = false;
    };
  }, [accessToken, complaint.complaint_id, demoMode]);

  const handleCommentCreated = useCallback(
    ({ comment }) => {
      if (!comment) return;
      setOptimisticComments(null);
      const existing = complaint.comments || [];
      if (existing.some((c) => c._id && c._id === comment._id)) return;
      onReplaceComplaint?.({ ...complaint, comments: [...existing, comment] });
    },
    [complaint, onReplaceComplaint]
  );

  const handleCommentUpdated = useCallback(
    ({ commentId, comment }) => {
      if (!comment) return;
      setOptimisticComments(null);
      const next = (complaint.comments || []).map((c) =>
        String(c._id) === String(commentId) ? { ...c, ...comment } : c
      );
      onReplaceComplaint?.({ ...complaint, comments: next });
    },
    [complaint, onReplaceComplaint]
  );

  const handleCommentDeleted = useCallback(
    ({ commentId, deletedBy, deletedAt }) => {
      setOptimisticComments(null);
      const next = (complaint.comments || []).map((c) =>
        String(c._id) === String(commentId)
          ? { ...c, is_deleted: true, message: "[Comment deleted]", deleted_by: deletedBy, deleted_at: deletedAt }
          : c
      );
      onReplaceComplaint?.({ ...complaint, comments: next });
    },
    [complaint, onReplaceComplaint]
  );

  const handleCommentReacted = useCallback(
    ({ commentId, reactions }) => {
      const next = (complaint.comments || []).map((c) =>
        String(c._id) === String(commentId) ? { ...c, reactions } : c
      );
      onReplaceComplaint?.({ ...complaint, comments: next });
    },
    [complaint, onReplaceComplaint]
  );

  const handleThreadRead = useCallback(({ receipts }) => {
    if (Array.isArray(receipts)) setReadReceipts(receipts);
  }, []);

  const handleWatchersUpdated = useCallback(({ watchers: nextWatchers }) => {
    if (Array.isArray(nextWatchers)) setWatchers(nextWatchers);
  }, []);

  const handleRemoteTicketUpdate = useCallback(
    (eventData) => {
      if (eventData?.version && eventData.version !== (complaint.version || 1)) {
        onRemoteVersionDrift?.(eventData);
      }
    },
    [complaint.version, onRemoteVersionDrift]
  );

  const collab = useTicketCollaboration({
    ticketId: complaint.complaint_id,
    accessToken,
    currentUser,
    demoMode,
    onCommentCreated: handleCommentCreated,
    onCommentUpdated: handleCommentUpdated,
    onCommentDeleted: handleCommentDeleted,
    onCommentReacted: handleCommentReacted,
    onThreadRead: handleThreadRead,
    onWatchersUpdated: handleWatchersUpdated,
    onTicketUpdated: handleRemoteTicketUpdate,
  });

  const viewers = initialViewers || collab.viewers;
  const typingUsers = initialTypingUsers || collab.typingUsers;

  // Detect active @mention query at end of composer
  const mentionMatch = useMemo(() => {
    const m = /(?:^|\s)@([a-zA-Z0-9._-]*)$/.exec(message);
    if (!m) return null;
    const needle = m[1].toLowerCase();
    const matches = mentionables.filter(
      (u) =>
        u.handle.toLowerCase().includes(needle) ||
        u.name.toLowerCase().includes(needle) ||
        u.email.toLowerCase().includes(needle)
    );
    return matches.slice(0, 5);
  }, [message, mentionables]);

  // Detect active /slash canned command at start or end of composer
  const slashMatches = useMemo(() => {
    const m = /(?:^|\s)\/([a-z0-9_-]*)$/i.exec(message);
    if (!m && !showCannedMenu) return null;
    const needle = (m?.[1] || "").toLowerCase();
    const visibleResponses = cannedResponses.filter((r) => canManage || r.visibility !== "internal");
    return visibleResponses.filter(
      (r) =>
        r.shortcut.toLowerCase().includes(needle) || r.title.toLowerCase().includes(needle)
    );
  }, [message, cannedResponses, canManage, showCannedMenu]);

  const insertMention = (person) => {
    setMessage((prev) => prev.replace(/(^|\s)@[a-zA-Z0-9._-]*$/, `$1@${person.handle} `));
  };

  const insertCannedResponse = (tpl) => {
    const expanded = applyCannedVars(tpl.body, complaint);
    setMessage((prev) => {
      if (/(?:^|\s)\/[a-z0-9_-]*$/i.test(prev)) {
        return prev.replace(/(^|\s)\/[a-z0-9_-]*$/i, `$1${expanded}`);
      }
      return prev ? `${prev}\n${expanded}` : expanded;
    });
    if (canManage && tpl.visibility === "internal") {
      setVisibility("internal");
    }
    setShowCannedMenu(false);
  };

  const myWatchEntry = useMemo(
    () =>
      watchers.find(
        (w) =>
          (currentUser?.id && w.userId === currentUser.id) ||
          (currentUser?.email && w.email?.toLowerCase() === currentUser.email.toLowerCase())
      ) || null,
    [watchers, currentUser]
  );

  const handleToggleWatch = async (notifyOn = "all") => {
    if (!currentUser && !demoMode) return;
    const prevWatchers = watchers;
    if (myWatchEntry && notifyOn === "unwatch") {
      setWatchers((prev) => prev.filter((w) => w.email !== myWatchEntry.email));
      if (demoMode || !accessToken) {
        onToast?.("Unfollowed ticket (Demo).", "info");
        return;
      }
      try {
        const res = await collabApi.unwatchTicket(accessToken, complaint.complaint_id);
        setWatchers(res.watchers || []);
        onToast?.("Unfollowed ticket.", "info");
      } catch (err) {
        setWatchers(prevWatchers);
        onToast?.(err.message, "error");
      }
      return;
    }

    const optimisticEntry = {
      userId: currentUser?.id || "demo-user",
      email: currentUser?.email || "demo@campus.edu",
      name: currentUser?.name || "Demo User",
      role: currentUser?.role || "Student",
      notifyOn,
      addedAt: new Date().toISOString(),
    };
    setWatchers((prev) => [
      ...prev.filter((w) => w.email !== optimisticEntry.email),
      optimisticEntry,
    ]);

    if (demoMode || !accessToken) {
      onToast?.(`Watching ticket (${notifyOn}) (Demo).`, "success");
      return;
    }
    try {
      const res = await collabApi.watchTicket(accessToken, complaint.complaint_id, notifyOn);
      setWatchers(res.watchers || []);
      onToast?.(`Watcher preference saved (${notifyOn}).`, "success");
    } catch (err) {
      setWatchers(prevWatchers);
      onToast?.(err.message, "error");
    }
  };

  const handleUploadAttachment = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    try {
      if (demoMode || !accessToken) {
        const localUrl = URL.createObjectURL(file);
        setPendingAttachments((prev) => [
          ...prev,
          {
            filename: file.name,
            originalName: file.name,
            mimeType: file.type || "application/octet-stream",
            size: file.size,
            url: localUrl,
          },
        ]);
        return;
      }
      const uploaded = await complaintsApi.uploadFile(accessToken, file);
      setPendingAttachments((prev) => [
        ...prev,
        {
          filename: uploaded.filename || file.name,
          originalName: uploaded.originalName || file.name,
          mimeType: uploaded.mimeType || file.type,
          size: uploaded.size || file.size,
          url: uploaded.url,
        },
      ]);
    } catch (err) {
      onToast?.(err.message || "Attachment upload failed.", "error");
    } finally {
      setUploadingFile(false);
      e.target.value = "";
    }
  };

  const handlePostComment = async (event) => {
    event.preventDefault();
    if (!message.trim()) return;
    const text = message.trim();
    const chosenVisibility = canManage ? visibility : "public";
    const tempId = `temp-${Date.now()}`;

    // Optimistic UI comment insert
    const optimisticItem = {
      _id: tempId,
      author: currentUser?.name || "Demo User",
      role: currentUser?.role || "Student",
      message: text,
      visibility: chosenVisibility,
      attachments: pendingAttachments,
      reactions: [],
      created_at: new Date().toISOString(),
      _optimistic: true,
    };

    const prevList = complaint.comments || [];
    setOptimisticComments([...prevList, optimisticItem]);
    setMessage("");
    setPendingAttachments([]);
    collab.stopTyping();
    setPosting(true);

    try {
      await onAddComment(complaint.complaint_id, {
        author: currentUser?.name || "Demo User",
        role: currentUser?.role || "Student",
        message: text,
        visibility: chosenVisibility,
        attachments: pendingAttachments,
      });
      setOptimisticComments(null);
    } catch (err) {
      // Roll back optimistic comment on error
      setOptimisticComments(null);
      setMessage(text);
      onToast?.(err.message || "Failed to post comment.", "error");
    } finally {
      setPosting(false);
    }
  };

  const handleToggleReaction = async (comment, emoji) => {
    if (!currentUser && !demoMode) return;
    const uid = currentUser?.id || "demo-user";
    const uname = currentUser?.name || "Demo User";
    const prevComments = complaint.comments || [];

    // Optimistic reaction update
    const computeNextReactions = (list = []) => {
      const copy = list.map((r) => ({ ...r, users: [...(r.users || [])] }));
      const group = copy.find((r) => r.emoji === emoji);
      if (group) {
        const idx = group.users.findIndex((u) => u.userId === uid);
        if (idx >= 0) group.users.splice(idx, 1);
        else group.users.push({ userId: uid, name: uname });
        return copy.filter((r) => r.users.length > 0);
      }
      return [...copy, { emoji, users: [{ userId: uid, name: uname }] }];
    };

    const optimisticList = prevComments.map((c) =>
      String(c._id) === String(comment._id)
        ? { ...c, reactions: computeNextReactions(c.reactions) }
        : c
    );
    onReplaceComplaint?.({ ...complaint, comments: optimisticList });

    if (demoMode || !accessToken || !comment._id || String(comment._id).startsWith("temp-")) return;
    try {
      const res = await collabApi.toggleReaction(
        accessToken,
        complaint.complaint_id,
        comment._id,
        emoji
      );
      const synced = prevComments.map((c) =>
        String(c._id) === String(comment._id) ? { ...c, reactions: res.reactions } : c
      );
      onReplaceComplaint?.({ ...complaint, comments: synced });
    } catch (err) {
      onReplaceComplaint?.({ ...complaint, comments: prevComments });
      onToast?.(err.message, "error");
    }
  };

  const handleSaveEdit = async (comment) => {
    if (!editingText.trim()) return;
    if (demoMode || !accessToken) {
      const next = (complaint.comments || []).map((c) =>
        String(c._id) === String(comment._id)
          ? {
              ...c,
              message: editingText.trim(),
              edited_at: new Date().toISOString(),
              edit_history: [
                ...(c.edit_history || []),
                {
                  previousMessage: c.message,
                  editedBy: currentUser?.name || "Demo User",
                  editedAt: new Date().toISOString(),
                },
              ],
            }
          : c
      );
      onReplaceComplaint?.({ ...complaint, comments: next });
      setEditingId(null);
      return;
    }
    try {
      const updated = await collabApi.editComment(
        accessToken,
        complaint.complaint_id,
        comment._id,
        editingText.trim()
      );
      onReplaceComplaint?.(updated);
      setEditingId(null);
      onToast?.("Comment updated (history saved).", "success");
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleDeleteComment = async (comment) => {
    if (demoMode || !accessToken) {
      const next = (complaint.comments || []).map((c) =>
        String(c._id) === String(comment._id)
          ? {
              ...c,
              is_deleted: true,
              message: "[Comment deleted]",
              deleted_by: currentUser?.name || "Demo User",
              deleted_at: new Date().toISOString(),
              edit_history: [
                ...(c.edit_history || []),
                {
                  previousMessage: c.message,
                  editedBy: `${currentUser?.name || "Demo User"} (deleted)`,
                  editedAt: new Date().toISOString(),
                },
              ],
            }
          : c
      );
      onReplaceComplaint?.({ ...complaint, comments: next });
      return;
    }
    try {
      const updated = await collabApi.deleteComment(
        accessToken,
        complaint.complaint_id,
        comment._id
      );
      onReplaceComplaint?.(updated);
      onToast?.("Comment deleted (audit history preserved).", "info");
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const canModifyComment = (c) => {
    if (c.is_deleted || c._optimistic) return false;
    if (!currentUser && !demoMode) return false;
    if (["Administrator", "Super Administrator"].includes(currentUser?.role || "")) return true;
    return (
      (c.author_id && c.author_id === currentUser?.id) ||
      (c.author_email && currentUser?.email && c.author_email.toLowerCase() === currentUser.email.toLowerCase()) ||
      c.author === currentUser?.name
    );
  };

  const presenceLabel =
    viewers.length === 1
      ? "1 person viewing"
      : `${viewers.length} people viewing`;

  return (
    <div className="detail-section">
      {/* Live Presence + Transport + Watchers Toolbar */}
      <div className="collab-header-bar">
        <div className="collab-presence-group">
          <h2 className="detail-section-title" style={{ margin: 0 }}>
            Live Thread ({comments.length})
          </h2>
          <span
            className="presence-pill"
            title={viewers.map((v) => `${v.name} (${v.role})`).join(", ") || "No active viewers"}
          >
            <span className="presence-dot" aria-hidden="true" />
            {presenceLabel}
          </span>
          <span className="meta-chip" title="Real-time transport">
            {collab.transport === "socket.io"
              ? "Socket.IO Live"
              : collab.transport === "sse-fallback"
                ? "SSE Fallback"
                : "Live Demo"}
          </span>
        </div>

        {(currentUser || demoMode) && (
          <div className="watcher-controls">
            {myWatchEntry ? (
              <>
                <select
                  aria-label="Watcher notification rule"
                  className="inline-select"
                  value={myWatchEntry.notifyOn || "all"}
                  onChange={(e) => handleToggleWatch(e.target.value)}
                >
                  <option value="all">Notify: All updates</option>
                  <option value="status_only">Notify: Status only</option>
                  <option value="mentions_only">Notify: @Mentions only</option>
                </select>
                <button
                  type="button"
                  className="btn btn-xs btn-secondary"
                  onClick={() => handleToggleWatch("unwatch")}
                >
                  Following ({watchers.length})
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-xs btn-secondary"
                onClick={() => handleToggleWatch("all")}
              >
                Follow Ticket ({watchers.length})
              </button>
            )}
          </div>
        )}
      </div>

      {/* Comments Feed */}
      <div className="comments-list">
        {comments.length === 0 ? (
          <p className="cell-sub">No follow-up comments yet.</p>
        ) : (
          comments.map((c, idx) => {
            const key = c._id || idx;
            const isInternal = c.visibility === "internal";
            const isEditing = editingId && String(editingId) === String(c._id);
            const hasHistory = Array.isArray(c.edit_history) && c.edit_history.length > 0;
            const historyOpen = openHistoryId && String(openHistoryId) === String(c._id);

            return (
              <div
                key={key}
                className={`comment-item ${isInternal ? "comment-internal" : ""} ${
                  c._optimistic ? "comment-optimistic" : ""
                }`}
              >
                <div className="comment-header">
                  <strong>{c.author}</strong>
                  <span className="comment-role-tag">{c.role}</span>
                  {isInternal && (
                    <span className="internal-note-pill">Internal Staff Note</span>
                  )}
                  <span className="cell-sub">
                    {c.created_at ? c.created_at.slice(0, 10) : ""}
                    {c.edited_at ? " · edited" : ""}
                  </span>
                  {canModifyComment(c) && !isEditing && (
                    <span className="comment-actions-inline">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => {
                          setEditingId(c._id);
                          setEditingText(c.message);
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => handleDeleteComment(c)}
                      >
                        Delete
                      </button>
                    </span>
                  )}
                  {hasHistory && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => setOpenHistoryId(historyOpen ? null : c._id)}
                    >
                      {historyOpen ? "Hide History" : `History (${c.edit_history.length})`}
                    </button>
                  )}
                </div>

                {isEditing ? (
                  <div className="comment-edit-box">
                    <textarea
                      rows={2}
                      aria-label="Edit comment text"
                      className="form-input form-input-sm"
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                    />
                    <div className="notif-inline-actions">
                      <button
                        type="button"
                        className="btn btn-xs btn-primary"
                        onClick={() => handleSaveEdit(c)}
                      >
                        Save Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-secondary"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`comment-text markdown-body ${c.is_deleted ? "cell-sub" : ""}`}
                    dangerouslySetInnerHTML={{ __html: renderSafeMarkdownHtml(c.message) }}
                  />
                )}

                {/* Inline Comment Attachments & Image Previews */}
                {Array.isArray(c.attachments) && c.attachments.length > 0 && (
                  <div className="comment-attachments-row">
                    {c.attachments.map((att, aIdx) => {
                      const href = getSafeAttachmentUrl(att.url, demoMode);
                      const isImg = att.mimeType?.startsWith("image/") && href !== "#";
                      return (
                        <a
                          key={aIdx}
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="comment-attachment-chip"
                        >
                          {isImg && (
                            <img
                              src={href}
                              alt={att.originalName}
                              className="comment-inline-thumb"
                              loading="lazy"
                              decoding="async"
                            />
                          )}
                          <span>{att.originalName}</span>
                        </a>
                      );
                    })}
                  </div>
                )}

                {/* Edit History Drawer */}
                {historyOpen && hasHistory && (
                  <div className="comment-history-drawer" role="region" aria-label="Comment edit history">
                    <strong>Revision History</strong>
                    {c.edit_history.map((h, hIdx) => (
                      <div key={hIdx} className="cell-sub">
                        <span>{h.editedBy} ({h.editedAt?.slice(0, 16)}): </span>
                        <code>{h.previousMessage}</code>
                      </div>
                    ))}
                  </div>
                )}

                {/* Emoji Reactions Bar */}
                {!c.is_deleted && (currentUser || demoMode) && (
                  <div className="reaction-bar">
                    {(c.reactions || []).map((r) => (
                      <button
                        key={r.emoji}
                        type="button"
                        className="reaction-chip is-active"
                        title={(r.users || []).map((u) => u.name).join(", ")}
                        onClick={() => handleToggleReaction(c, r.emoji)}
                      >
                        {r.emoji} {r.users?.length || 0}
                      </button>
                    ))}
                    <div className="reaction-picker-inline">
                      {REACTION_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          className="reaction-add-btn"
                          aria-label={`React with ${emoji}`}
                          onClick={() => handleToggleReaction(c, emoji)}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Read Receipts & Typing Indicators */}
      {readReceipts.length > 0 && (
        <div className="read-receipts-bar cell-sub" aria-label="Read receipts">
          Seen by {readReceipts.map((r) => r.name).join(", ")}
        </div>
      )}
      {typingUsers.length > 0 && (
        <div className="typing-indicator-bar" role="status" aria-live="polite">
          {typingUsers.map((u) => u.name).join(", ")}{" "}
          {typingUsers.length === 1 ? "is typing..." : "are typing..."}
        </div>
      )}

      {/* Rich Composer */}
      {currentUser || demoMode ? (
        <form className="comment-form" onSubmit={handlePostComment}>
          {canManage && (
            <div className="why-assigned-box">
              <div className="suggest-reply-bar">
                <strong>Why Assigned (Skill &amp; Workload Score)</strong>
                <button
                  type="button"
                  className="btn btn-xs btn-secondary"
                  onClick={onSmartAssign}
                  disabled={smartAssigning}
                >
                  {smartAssigning ? "Scoring..." : "Smart Auto-Assign"}
                </button>
              </div>
              {assignmentExplain ? (
                <>
                  <p className="cell-sub" style={{ margin: "4px 0" }}>
                    {assignmentExplain.summary}
                  </p>
                  <div className="chat-citations">
                    {(assignmentExplain.factors || []).map((f) => (
                      <span key={f.factor} className="meta-chip" title={f.detail}>
                        {f.factor}: {f.points}/{f.weight}
                      </span>
                    ))}
                  </div>
                </>
              ) : (
                <p className="cell-sub" style={{ margin: "4px 0 0" }}>
                  Click &ldquo;Smart Auto-Assign&rdquo; to evaluate officer skills, shift hours, leave status &amp; capacity.
                </p>
              )}
            </div>
          )}

          <div className="suggest-reply-bar">
            <div className="notif-inline-actions">
              <span className="cell-sub">
                Posting as <strong>{currentUser?.name || "Demo User"}</strong>
              </span>
              {canManage && (
                <div role="group" aria-label="Comment visibility" className="visibility-toggle">
                  <button
                    type="button"
                    className={`btn btn-xs ${visibility === "public" ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setVisibility("public")}
                  >
                    Public Reply
                  </button>
                  <button
                    type="button"
                    className={`btn btn-xs ${visibility === "internal" ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setVisibility("internal")}
                  >
                    Internal Note
                  </button>
                </div>
              )}
            </div>

            {canManage && (
              <div className="suggest-reply-controls">
                <button
                  type="button"
                  className="btn btn-xs btn-secondary"
                  onClick={() => setShowCannedMenu((v) => !v)}
                >
                  /Canned
                </button>
                <select
                  aria-label="Suggested reply tone"
                  className="inline-select"
                  value={replyTone}
                  onChange={(e) => onChangeReplyTone(e.target.value)}
                >
                  <option value="empathetic">Empathetic</option>
                  <option value="formal">Formal</option>
                  <option value="concise">Concise</option>
                </select>
                <button
                  type="button"
                  className="btn btn-xs btn-secondary"
                  onClick={onSuggestReply}
                  disabled={suggestingReply}
                >
                  {suggestingReply ? "Drafting..." : "Suggest Reply"}
                </button>
              </div>
            )}
          </div>

          {replyCitations?.length > 0 && (
            <div className="chat-citations" aria-label="Policy citations for draft">
              <span className="cell-sub">Policy references:</span>
              {replyCitations.map((c) => (
                <span key={c.sourceId} className="meta-chip">
                  [{c.sourceId}] {c.title}
                </span>
              ))}
            </div>
          )}

          {/* @Mention Autocomplete Popover */}
          {mentionMatch && mentionMatch.length > 0 && (
            <div className="collab-autocomplete-menu" role="listbox" aria-label="Mention staff suggestions">
              {mentionMatch.map((person) => (
                <button
                  key={person.email}
                  type="button"
                  role="option"
                  className="collab-autocomplete-item"
                  onClick={() => insertMention(person)}
                >
                  <strong>@{person.handle}</strong>
                  <span>{person.name}</span>
                  <span className="cell-sub">{person.role}</span>
                </button>
              ))}
            </div>
          )}

          {/* /Slash Canned Responses Autocomplete Popover */}
          {slashMatches && slashMatches.length > 0 && (
            <div className="collab-autocomplete-menu" role="listbox" aria-label="Canned response shortcuts">
              {slashMatches.map((tpl) => (
                <button
                  key={tpl.shortcut}
                  type="button"
                  role="option"
                  className="collab-autocomplete-item"
                  onClick={() => insertCannedResponse(tpl)}
                >
                  <code>/{tpl.shortcut}</code>
                  <span>{tpl.title}</span>
                  {tpl.visibility === "internal" && (
                    <span className="internal-note-pill">Internal</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Pending Attachment Previews */}
          {pendingAttachments.length > 0 && (
            <div className="comment-attachments-row">
              {pendingAttachments.map((att, idx) => (
                <span key={idx} className="comment-attachment-chip">
                  {att.mimeType?.startsWith("image/") && (
                    <img
                      src={getSafeAttachmentUrl(att.url, demoMode)}
                      alt={att.originalName}
                      className="comment-inline-thumb"
                      loading="lazy"
                      decoding="async"
                    />
                  )}
                  <span>{att.originalName}</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    aria-label={`Remove ${att.originalName}`}
                    onClick={() =>
                      setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="comment-submit-row">
            <label htmlFor={composerId} className="visually-hidden">
              Comment
            </label>
            <textarea
              id={composerId}
              rows={2}
              className="form-input form-input-sm"
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                collab.emitTyping();
              }}
              placeholder="Write Markdown (**bold**, `code`), type @ to mention staff or /closing for canned responses..."
              required
            />
            <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer" }}>
              {uploadingFile ? "..." : "Attach"}
              <input
                type="file"
                accept="image/*,.pdf,.txt"
                style={{ display: "none" }}
                onChange={handleUploadAttachment}
              />
            </label>
            <button type="submit" className="btn btn-primary btn-sm" disabled={posting}>
              {posting
                ? "Posting..."
                : visibility === "internal" && canManage
                  ? "Post Note"
                  : "Post"}
            </button>
          </div>
        </form>
      ) : (
        <p className="cell-sub">Sign in to post follow-up comments.</p>
      )}
    </div>
  );
}
