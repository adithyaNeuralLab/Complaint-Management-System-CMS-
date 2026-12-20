import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { API_BASE_URL } from "../constants/complaints.js";
import { collabApi } from "../services/apiClient.js";

/**
 * Real-time ticket collaboration hook:
 * - Connects to Socket.IO with JWT handshake auth and joins `ticket:<ticketId>`
 * - Falls back gracefully to SSE (`/api/events`) + REST presence polling if Socket.IO fails
 * - Tracks live viewer presence ("3 people viewing"), typing indicators, and thread events
 */
export function useTicketCollaboration({
  ticketId,
  accessToken,
  currentUser,
  demoMode = false,
  onCommentCreated,
  onCommentUpdated,
  onCommentDeleted,
  onCommentReacted,
  onThreadRead,
  onWatchersUpdated,
  onTicketUpdated,
}) {
  const [transport, setTransport] = useState(demoMode ? "demo" : "connecting");
  const [viewers, setViewers] = useState(() =>
    demoMode && currentUser
      ? [{ userId: currentUser.id || "demo-1", name: currentUser.name, role: currentUser.role }]
      : []
  );
  const [typingUsers, setTypingUsers] = useState([]);

  const socketRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const callbacksRef = useRef({
    onCommentCreated,
    onCommentUpdated,
    onCommentDeleted,
    onCommentReacted,
    onThreadRead,
    onWatchersUpdated,
    onTicketUpdated,
  });

  useEffect(() => {
    callbacksRef.current = {
      onCommentCreated,
      onCommentUpdated,
      onCommentDeleted,
      onCommentReacted,
      onThreadRead,
      onWatchersUpdated,
      onTicketUpdated,
    };
  }, [
    onCommentCreated,
    onCommentUpdated,
    onCommentDeleted,
    onCommentReacted,
    onThreadRead,
    onWatchersUpdated,
    onTicketUpdated,
  ]);

  useEffect(() => {
    if (!ticketId || demoMode || !accessToken) {
      return undefined;
    }

    let cancelled = false;
    let sseFallback = null;

    const activateSseFallback = () => {
      if (cancelled || sseFallback || typeof EventSource === "undefined") return;
      setTransport("sse-fallback");
      try {
        const es = new EventSource(`${API_BASE_URL}/api/events`);
        sseFallback = es;
        es.addEventListener("comment:created", (e) => {
          const data = JSON.parse(e.data);
          if (data.ticketId === ticketId) callbacksRef.current.onCommentCreated?.(data);
        });
        es.addEventListener("comment:updated", (e) => {
          const data = JSON.parse(e.data);
          if (data.ticketId === ticketId) callbacksRef.current.onCommentUpdated?.(data);
        });
        es.addEventListener("comment:deleted", (e) => {
          const data = JSON.parse(e.data);
          if (data.ticketId === ticketId) callbacksRef.current.onCommentDeleted?.(data);
        });
        es.addEventListener("comment:reacted", (e) => {
          const data = JSON.parse(e.data);
          if (data.ticketId === ticketId) callbacksRef.current.onCommentReacted?.(data);
        });
        es.addEventListener("thread:read", (e) => {
          const data = JSON.parse(e.data);
          if (data.ticketId === ticketId) callbacksRef.current.onThreadRead?.(data);
        });
        es.addEventListener("watchers:updated", (e) => {
          const data = JSON.parse(e.data);
          if (data.ticketId === ticketId) callbacksRef.current.onWatchersUpdated?.(data);
        });
      } catch {
        // Ignore EventSource init error in restricted environments
      }
      collabApi
        .getPresence(accessToken, ticketId)
        .then((p) => {
          if (!cancelled && Array.isArray(p?.viewers)) setViewers(p.viewers);
        })
        .catch(() => {});
    };

    const socket = io(API_BASE_URL, {
      auth: { token: accessToken },
      transports: ["websocket", "polling"],
      reconnectionAttempts: 3,
      timeout: 5000,
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      if (cancelled) return;
      setTransport("socket.io");
      if (sseFallback) {
        sseFallback.close();
        sseFallback = null;
      }
      socket.emit("ticket:join", { ticketId }, (ack) => {
        if (!cancelled && ack?.ok && Array.isArray(ack.presence?.viewers)) {
          setViewers(ack.presence.viewers);
        }
      });
    });

    socket.on("connect_error", () => {
      activateSseFallback();
    });

    socket.on("presence:update", (data) => {
      if (!cancelled && data?.ticketId === ticketId && Array.isArray(data.viewers)) {
        setViewers(data.viewers);
      }
    });

    socket.on("typing:update", (data) => {
      if (!cancelled && data?.ticketId === ticketId && Array.isArray(data.typingUsers)) {
        const filtered = data.typingUsers.filter(
          (u) => !currentUser?.id || u.userId !== currentUser.id
        );
        setTypingUsers(filtered);
      }
    });

    socket.on("comment:created", (data) => {
      if (!cancelled && data?.ticketId === ticketId) callbacksRef.current.onCommentCreated?.(data);
    });
    socket.on("comment:updated", (data) => {
      if (!cancelled && data?.ticketId === ticketId) callbacksRef.current.onCommentUpdated?.(data);
    });
    socket.on("comment:deleted", (data) => {
      if (!cancelled && data?.ticketId === ticketId) callbacksRef.current.onCommentDeleted?.(data);
    });
    socket.on("comment:reacted", (data) => {
      if (!cancelled && data?.ticketId === ticketId) callbacksRef.current.onCommentReacted?.(data);
    });
    socket.on("thread:read", (data) => {
      if (!cancelled && data?.ticketId === ticketId) callbacksRef.current.onThreadRead?.(data);
    });
    socket.on("watchers:updated", (data) => {
      if (!cancelled && data?.ticketId === ticketId) callbacksRef.current.onWatchersUpdated?.(data);
    });
    socket.on("ticket:updated", (data) => {
      if (!cancelled && data?.ticketId === ticketId) callbacksRef.current.onTicketUpdated?.(data);
    });

    return () => {
      cancelled = true;
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (socket.connected) {
        socket.emit("typing:stop", { ticketId });
        socket.emit("ticket:leave", { ticketId });
      }
      socket.disconnect();
      socketRef.current = null;
      if (sseFallback) sseFallback.close();
    };
  }, [ticketId, accessToken, demoMode, currentUser?.id]);

  const emitTyping = useCallback(() => {
    const sock = socketRef.current;
    if (!sock || !sock.connected || !ticketId) return;
    sock.emit("typing:start", { ticketId });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      if (sock.connected) sock.emit("typing:stop", { ticketId });
    }, 3000);
  }, [ticketId]);

  const stopTyping = useCallback(() => {
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    const sock = socketRef.current;
    if (sock && sock.connected && ticketId) {
      sock.emit("typing:stop", { ticketId });
    }
  }, [ticketId]);

  return {
    transport: demoMode ? "demo" : transport,
    viewers,
    viewerCount: viewers.length,
    typingUsers,
    emitTyping,
    stopTyping,
  };
}
