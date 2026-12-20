import type { Server as HttpServer } from "http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { Complaint } from "../../models";
import { canViewerAccessConfidential, isPrivilegeStaff } from "../complaintHelpers";
import { logger } from "../../utils/logger";
import { broadcastEvent } from "../../utils/notifications";
import { verifyAccessToken, type AccessTokenClaims } from "../../utils/security";

export interface TicketViewerPresence {
  userId: string;
  name: string;
  email: string;
  role: string;
  joinedAt: string;
}

export interface TypingUserInfo {
  userId: string;
  name: string;
  role: string;
}

interface SocketData {
  user?: AccessTokenClaims;
  joinedTickets?: Set<string>;
}

let ioInstance: SocketIOServer | null = null;

// ticketId -> Map<socketId, TicketViewerPresence>
const ticketPresence = new Map<string, Map<string, TicketViewerPresence>>();
// ticketId -> Map<userId, { info: TypingUserInfo; timer: ReturnType<typeof setTimeout> }>
const ticketTyping = new Map<
  string,
  Map<string, { info: TypingUserInfo; timer: ReturnType<typeof setTimeout> }>
>();

const TYPING_TTL_MS = 6_000;

export function ticketRoomName(ticketId: string): string {
  return `ticket:${ticketId.trim()}`;
}

export function departmentRoomName(department: string): string {
  return `dept:${department.trim().toLowerCase()}`;
}

export function userRoomName(userId: string): string {
  return `user:${userId.trim()}`;
}

export function getTicketPresence(ticketId: string): {
  ticketId: string;
  count: number;
  viewers: TicketViewerPresence[];
} {
  const roomMap = ticketPresence.get(ticketId);
  if (!roomMap) return { ticketId, count: 0, viewers: [] };

  // Deduplicate by userId so multi-tab sessions count as 1 viewer
  const uniqueByUser = new Map<string, TicketViewerPresence>();
  for (const viewer of roomMap.values()) {
    if (!uniqueByUser.has(viewer.userId)) {
      uniqueByUser.set(viewer.userId, viewer);
    }
  }
  const viewers = Array.from(uniqueByUser.values());
  return { ticketId, count: viewers.length, viewers };
}

function getTicketTypingList(ticketId: string): TypingUserInfo[] {
  const map = ticketTyping.get(ticketId);
  if (!map) return [];
  return Array.from(map.values()).map((entry) => entry.info);
}

function emitPresenceUpdate(ticketId: string): void {
  const snapshot = getTicketPresence(ticketId);
  if (ioInstance) {
    ioInstance.to(ticketRoomName(ticketId)).emit("presence:update", snapshot);
  }
}

function emitTypingUpdate(ticketId: string): void {
  const typingUsers = getTicketTypingList(ticketId);
  if (ioInstance) {
    ioInstance.to(ticketRoomName(ticketId)).emit("typing:update", {
      ticketId,
      typingUsers,
    });
  }
}

function clearUserTyping(ticketId: string, userId: string): void {
  const map = ticketTyping.get(ticketId);
  if (!map) return;
  const entry = map.get(userId);
  if (!entry) return;
  clearTimeout(entry.timer);
  map.delete(userId);
  if (map.size === 0) ticketTyping.delete(ticketId);
  emitTypingUpdate(ticketId);
}

function removeSocketFromTicket(socket: Socket, ticketId: string): void {
  const data = socket.data as SocketData;
  data.joinedTickets?.delete(ticketId);
  void socket.leave(ticketRoomName(ticketId));

  const roomMap = ticketPresence.get(ticketId);
  if (roomMap) {
    roomMap.delete(socket.id);
    if (roomMap.size === 0) ticketPresence.delete(ticketId);
  }
  if (data.user?.sub) {
    clearUserTyping(ticketId, data.user.sub);
  }
  emitPresenceUpdate(ticketId);
}

export function attachSocketServer(
  httpServer: HttpServer,
  allowedOrigins: Set<string>
): SocketIOServer {
  if (ioInstance) return ioInstance;

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, cb) => {
        if (!origin || allowedOrigins.has(origin) || allowedOrigins.has("*")) {
          cb(null, true);
          return;
        }
        cb(new Error("CORS origin not allowed for Socket.IO"));
      },
      credentials: false,
    },
    transports: ["websocket", "polling"],
    pingInterval: 25_000,
    pingTimeout: 20_000,
  });

  // JWT handshake authentication middleware
  io.use((socket, next) => {
    const authToken =
      typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token : "";
    const headerAuth =
      typeof socket.handshake.headers?.authorization === "string"
        ? socket.handshake.headers.authorization
        : "";
    const bearer = headerAuth.startsWith("Bearer ") ? headerAuth.slice(7).trim() : "";
    const rawToken = authToken || bearer;

    if (!rawToken) {
      next(new Error("AUTH_REQUIRED: Missing JWT access token"));
      return;
    }

    try {
      const decoded = verifyAccessToken(rawToken);
      const data = socket.data as SocketData;
      data.user = decoded;
      data.joinedTickets = new Set<string>();
      next();
    } catch {
      next(new Error("AUTH_INVALID: Invalid or expired JWT access token"));
    }
  });

  io.on("connection", (socket) => {
    const data = socket.data as SocketData;
    const user = data.user;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    // Automatically join personal room and department room
    void socket.join(userRoomName(user.sub));
    if (user.department) {
      void socket.join(departmentRoomName(user.department));
    }

    socket.emit("collab:connected", {
      transport: "socket.io",
      userId: user.sub,
      department: user.department,
      ts: new Date().toISOString(),
    });

    socket.on(
      "ticket:join",
      async (
        payload: { ticketId?: string } | string,
        ack?: (resp: { ok: boolean; error?: string; presence?: ReturnType<typeof getTicketPresence> }) => void
      ) => {
        const ticketId =
          typeof payload === "string" ? payload.trim() : String(payload?.ticketId || "").trim();
        if (!ticketId) {
          ack?.({ ok: false, error: "ticketId is required" });
          return;
        }

        // Verify confidential access before admitting socket into ticket room
        const ticket = await Complaint.findOne({ complaint_id: ticketId })
          .select("complaint_id is_confidential reporter_user_id student_email assigned_user_email")
          .lean()
          .catch(() => null);

        if (ticket && !canViewerAccessConfidential(ticket, user)) {
          ack?.({ ok: false, error: "Forbidden: confidential ticket access denied" });
          return;
        }

        await socket.join(ticketRoomName(ticketId));
        data.joinedTickets?.add(ticketId);

        let roomMap = ticketPresence.get(ticketId);
        if (!roomMap) {
          roomMap = new Map<string, TicketViewerPresence>();
          ticketPresence.set(ticketId, roomMap);
        }
        roomMap.set(socket.id, {
          userId: user.sub,
          name: user.name,
          email: user.email,
          role: user.role,
          joinedAt: new Date().toISOString(),
        });

        emitPresenceUpdate(ticketId);
        const snapshot = getTicketPresence(ticketId);
        ack?.({ ok: true, presence: snapshot });
      }
    );

    socket.on("ticket:leave", (payload: { ticketId?: string } | string) => {
      const ticketId =
        typeof payload === "string" ? payload.trim() : String(payload?.ticketId || "").trim();
      if (!ticketId) return;
      removeSocketFromTicket(socket, ticketId);
    });

    socket.on("typing:start", (payload: { ticketId?: string }) => {
      const ticketId = String(payload?.ticketId || "").trim();
      if (!ticketId || !data.joinedTickets?.has(ticketId)) return;

      let map = ticketTyping.get(ticketId);
      if (!map) {
        map = new Map();
        ticketTyping.set(ticketId, map);
      }
      const existing = map.get(user.sub);
      if (existing) clearTimeout(existing.timer);

      const timer = setTimeout(() => {
        clearUserTyping(ticketId, user.sub);
      }, TYPING_TTL_MS);
      if (typeof timer.unref === "function") timer.unref();

      map.set(user.sub, {
        info: { userId: user.sub, name: user.name, role: user.role },
        timer,
      });
      emitTypingUpdate(ticketId);
    });

    socket.on("typing:stop", (payload: { ticketId?: string }) => {
      const ticketId = String(payload?.ticketId || "").trim();
      if (!ticketId) return;
      clearUserTyping(ticketId, user.sub);
    });

    socket.on("disconnect", () => {
      const joined = Array.from(data.joinedTickets || []);
      for (const tid of joined) {
        removeSocketFromTicket(socket, tid);
      }
    });
  });

  ioInstance = io;
  logger.info("Socket.IO real-time collaboration hub attached (JWT auth + ticket/department rooms)");
  return io;
}

export function getSocketServer(): SocketIOServer | null {
  return ioInstance;
}

export function emitToTicketRoom(
  ticketId: string,
  eventName: string,
  payload: unknown,
  options: { staffOnly?: boolean; mirrorSse?: boolean } = {}
): void {
  const { staffOnly = false, mirrorSse = true } = options;

  if (ioInstance) {
    const room = ticketRoomName(ticketId);
    if (staffOnly) {
      // Deliver internal-only notes strictly to verified staff sockets in the ticket room
      const roomSockets = ioInstance.sockets.adapter.rooms.get(room);
      if (roomSockets) {
        for (const sid of roomSockets) {
          const sock = ioInstance.sockets.sockets.get(sid);
          const sockUser = (sock?.data as SocketData | undefined)?.user;
          if (sock && isPrivilegeStaff(sockUser)) {
            sock.emit(eventName, payload);
          }
        }
      }
    } else {
      ioInstance.to(room).emit(eventName, payload);
    }
  }

  // Mirror non-internal events over SSE so SSE-fallback clients remain synchronized
  if (mirrorSse && !staffOnly) {
    broadcastEvent(eventName, payload);
  }
}

export function emitToDepartmentRoom(
  department: string,
  eventName: string,
  payload: unknown
): void {
  if (!ioInstance || !department) return;
  ioInstance.to(departmentRoomName(department)).emit(eventName, payload);
}

export function emitToUserRoom(userId: string, eventName: string, payload: unknown): void {
  if (!ioInstance || !userId) return;
  ioInstance.to(userRoomName(userId)).emit(eventName, payload);
}

export async function closeSocketServer(): Promise<void> {
  for (const map of ticketTyping.values()) {
    for (const entry of map.values()) {
      clearTimeout(entry.timer);
    }
  }
  ticketTyping.clear();
  ticketPresence.clear();

  if (ioInstance) {
    const serverToClose = ioInstance;
    ioInstance = null;
    await new Promise<void>((resolve) => {
      serverToClose.close(() => resolve());
    });
  }
}
