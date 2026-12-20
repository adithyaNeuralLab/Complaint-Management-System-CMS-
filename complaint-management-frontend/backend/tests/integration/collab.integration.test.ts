import http from "http";
import type { AddressInfo } from "net";
import type { Express } from "express";
import { io as createClient, type Socket as ClientSocket } from "socket.io-client";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { NotificationLog } from "../../models";
import { attachSocketServer, closeSocketServer } from "../../services/collab";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

function waitForEvent<T>(socket: ClientSocket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Socket.IO event '${event}'`));
    }, timeoutMs);
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

describe("Real-Time Collaboration Integration (Socket.IO, Presence, Typing, Internal Notes, Mentions, Canned, Conflicts & Watchers)", () => {
  let app: Express;
  let httpServer: http.Server | null = null;
  let baseUrl = "";
  const activeClients: ClientSocket[] = [];

  beforeAll(async () => {
    app = await startTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase();
    httpServer = http.createServer(app);
    attachSocketServer(httpServer, new Set(["*"]));
    await new Promise<void>((resolve) => httpServer!.listen(0, "127.0.0.1", () => resolve()));
    const addr = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    for (const c of activeClients.splice(0)) {
      c.disconnect();
    }
    await closeSocketServer();
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
      httpServer = null;
    }
  });

  afterAll(async () => {
    await stopTestContext();
  });

  function connectSocket(token?: string): ClientSocket {
    const sock = createClient(baseUrl, {
      auth: token ? { token } : {},
      transports: ["websocket"],
      reconnection: false,
      timeout: 3000,
    });
    activeClients.push(sock);
    return sock;
  }

  it("authenticates Socket.IO via JWT, tracks live presence & typing, and isolates staff-only internal notes", async () => {
    const coord = await loginAs(app, "coord@campus.edu");
    const student = await loginAs(app, "student@campus.edu");

    // 1. Unauthenticated Socket.IO connection is rejected
    const unauthSock = connectSocket();
    const unauthErr = await waitForEvent<Error>(unauthSock, "connect_error");
    expect(unauthErr.message).toContain("AUTH_REQUIRED");

    // 2. Connect coordinator and student sockets with valid JWTs
    const coordSock = connectSocket(coord.accessToken);
    const studentSock = connectSocket(student.accessToken);
    await Promise.all([
      waitForEvent(coordSock, "connect"),
      waitForEvent(studentSock, "connect"),
    ]);

    // 3. Both join ticket:C001 -> presence count becomes 2
    const coordJoinAck = await new Promise<{ ok: boolean; presence?: { count: number } }>((res) => {
      coordSock.emit("ticket:join", { ticketId: "C001" }, res);
    });
    expect(coordJoinAck.ok).toBe(true);
    expect(coordJoinAck.presence?.count).toBe(1);

    const presenceUpdatePromise = waitForEvent<{ ticketId: string; count: number }>(
      coordSock,
      "presence:update"
    );
    const studentJoinAck = await new Promise<{ ok: boolean; presence?: { count: number } }>((res) => {
      studentSock.emit("ticket:join", { ticketId: "C001" }, res);
    });
    expect(studentJoinAck.ok).toBe(true);
    expect(studentJoinAck.presence?.count).toBe(2);
    const presenceEvt = await presenceUpdatePromise;
    expect(presenceEvt.count).toBe(2);

    // REST presence fallback matches live Socket.IO presence
    const presenceRest = await request(app)
      .get("/api/collab/tickets/C001/presence")
      .set("Authorization", `Bearer ${coord.accessToken}`);
    expect(presenceRest.status).toBe(200);
    expect(presenceRest.body.count).toBe(2);

    // 4. Live typing indicator broadcast
    const typingPromise = waitForEvent<{ ticketId: string; typingUsers: Array<{ name: string }> }>(
      studentSock,
      "typing:update"
    );
    coordSock.emit("typing:start", { ticketId: "C001" });
    const typingEvt = await typingPromise;
    expect(typingEvt.typingUsers.some((u) => u.name.includes("Vikram"))).toBe(true);
    coordSock.emit("typing:stop", { ticketId: "C001" });

    // 5. Internal-only staff note delivered ONLY to staff socket & redacted from student GET
    let studentReceivedInternal = false;
    studentSock.on("comment:created", (evt: { comment?: { visibility?: string } }) => {
      if (evt.comment?.visibility === "internal") {
        studentReceivedInternal = true;
      }
    });
    const coordInternalPromise = waitForEvent<{ comment: { visibility: string; message: string } }>(
      coordSock,
      "comment:created"
    );

    const internalPost = await request(app)
      .post("/api/complaints/C001/comments")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({
        message: "**Internal:** Checking vendor quote with @hod before replying.",
        visibility: "internal",
      });
    expect(internalPost.status).toBe(201);
    const coordInternalEvt = await coordInternalPromise;
    expect(coordInternalEvt.comment.visibility).toBe("internal");

    // Student cannot post internal notes (403) and does not see internal notes in GET
    const studentInternalAttempt = await request(app)
      .post("/api/complaints/C001/comments")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ message: "Trying internal note", visibility: "internal" });
    expect(studentInternalAttempt.status).toBe(403);

    const studentTicket = await request(app)
      .get("/api/complaints/track/C001")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(studentTicket.status).toBe(200);
    expect(
      (studentTicket.body.comments || []).some(
        (c: { visibility?: string }) => c.visibility === "internal"
      )
    ).toBe(false);
    expect(studentReceivedInternal).toBe(false);
  });

  it("supports comment edit/delete with history, emoji reactions, read receipts, @mentions & canned responses", async () => {
    const admin = await loginAs(app, "admin@campus.edu");
    const coord = await loginAs(app, "coord@campus.edu");
    const student = await loginAs(app, "student@campus.edu");

    // Post rich Markdown comment mentioning @hod with an image attachment
    const postRes = await request(app)
      .post("/api/complaints/C001/comments")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({
        message: "Dispatched plumber **on-site**. Looping in @hod for review.",
        visibility: "public",
        attachments: [
          {
            filename: "pipe-fix.png",
            originalName: "pipe-fix.png",
            mimeType: "image/png",
            size: 10240,
            url: "/uploads/pipe-fix.png",
          },
        ],
      });
    expect(postRes.status).toBe(201);
    const createdComment = postRes.body.comments[postRes.body.comments.length - 1];
    expect(createdComment.mentions).toContain("hod@campus.edu");
    expect(createdComment.attachments).toHaveLength(1);

    // Verify @mention triggered a notification for hod@campus.edu
    const mentionNotif = await NotificationLog.findOne({
      recipientEmail: "hod@campus.edu",
      ticketId: "C001",
    }).lean();
    expect(mentionNotif).toBeTruthy();

    // Non-author student cannot edit coordinator's comment (403)
    const forbiddenEdit = await request(app)
      .patch(`/api/collab/tickets/C001/comments/${createdComment._id}`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ message: "Unauthorized edit" });
    expect(forbiddenEdit.status).toBe(403);

    // Author edits comment -> edit_history preserves previousMessage
    const editRes = await request(app)
      .patch(`/api/collab/tickets/C001/comments/${createdComment._id}`)
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ message: "Plumber completed valve replacement. Verified working!" });
    expect(editRes.status).toBe(200);
    const edited = editRes.body.comments.find(
      (c: { _id: string }) => String(c._id) === String(createdComment._id)
    );
    expect(edited.edited_at).toBeTruthy();
    expect(edited.edit_history).toHaveLength(1);
    expect(edited.edit_history[0].previousMessage).toContain("Dispatched plumber");

    // Toggle emoji reaction ON then OFF
    const reactOn = await request(app)
      .post(`/api/collab/tickets/C001/comments/${createdComment._id}/reactions`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ emoji: "👍" });
    expect(reactOn.status).toBe(200);
    expect(reactOn.body.reactions[0].emoji).toBe("👍");
    expect(reactOn.body.reactions[0].users).toHaveLength(1);

    const reactOff = await request(app)
      .post(`/api/collab/tickets/C001/comments/${createdComment._id}/reactions`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ emoji: "👍" });
    expect(reactOff.status).toBe(200);
    expect(reactOff.body.reactions).toHaveLength(0);

    // Read receipt recorded for student
    const readRes = await request(app)
      .post("/api/collab/tickets/C001/read")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ lastCommentId: String(createdComment._id) });
    expect(readRes.status).toBe(200);
    expect(readRes.body.receipts.some((r: { name: string }) => r.name.includes("Aarav"))).toBe(true);

    // Soft-delete preserves history
    const delRes = await request(app)
      .delete(`/api/collab/tickets/C001/comments/${createdComment._id}`)
      .set("Authorization", `Bearer ${coord.accessToken}`);
    expect(delRes.status).toBe(200);
    const deletedComment = delRes.body.comments.find(
      (c: { _id: string }) => String(c._id) === String(createdComment._id)
    );
    expect(deletedComment.is_deleted).toBe(true);
    expect(deletedComment.edit_history.length).toBeGreaterThanOrEqual(2);

    // Mentionables directory & Canned responses library CRUD
    const mentionablesRes = await request(app)
      .get("/api/collab/mentionables")
      .set("Authorization", `Bearer ${coord.accessToken}`);
    expect(mentionablesRes.status).toBe(200);
    expect(mentionablesRes.body.users.length).toBeGreaterThanOrEqual(4);

    const cannedList = await request(app)
      .get("/api/collab/canned-responses")
      .set("Authorization", `Bearer ${coord.accessToken}`);
    expect(cannedList.status).toBe(200);
    expect(cannedList.body.responses.some((r: { shortcut: string }) => r.shortcut === "closing")).toBe(true);

    const cannedCreate = await request(app)
      .post("/api/collab/canned-responses")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({
        shortcut: "/wifi-reset",
        title: "Wi-Fi AP Reset Notice",
        category: "IT & Wi-Fi",
        visibility: "public",
        body: "Access point restarted for **{{ticketId}}**.",
      });
    expect(cannedCreate.status).toBe(201);
    expect(cannedCreate.body.response.shortcut).toBe("wifi-reset");

    const cannedPatch = await request(app)
      .patch("/api/collab/canned-responses/wifi-reset")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ title: "Updated Wi-Fi Reset" });
    expect(cannedPatch.status).toBe(200);
    expect(cannedPatch.body.response.title).toBe("Updated Wi-Fi Reset");

    const cannedDel = await request(app)
      .delete("/api/collab/canned-responses/wifi-reset")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(cannedDel.status).toBe(200);
    expect(cannedDel.body.deleted).toBe(true);
  });

  it("handles two-officer optimistic concurrency conflicts (HTTP 409) and watcher follow/unfollow notification rules", async () => {
    const coord = await loginAs(app, "coord@campus.edu");
    const hod = await loginAs(app, "hod@campus.edu");
    const student = await loginAs(app, "student@campus.edu");

    // 1. Student watches C001 with notifyOn = "status_only"
    const watchRes = await request(app)
      .post("/api/collab/tickets/C001/watch")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ notifyOn: "status_only" });
    expect(watchRes.status).toBe(200);
    expect(watchRes.body.watching).toBe(true);

    const watchersList = await request(app)
      .get("/api/collab/tickets/C001/watchers")
      .set("Authorization", `Bearer ${coord.accessToken}`);
    expect(watchersList.status).toBe(200);
    expect(watchersList.body.watchers).toHaveLength(1);

    // Posting a comment does NOT trigger watcher notification because rule is status_only
    await NotificationLog.deleteMany({ recipientEmail: "student@campus.edu" });
    await request(app)
      .post("/api/complaints/C001/comments")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ message: "Routine inspection update." });
    const afterCommentCount = await NotificationLog.countDocuments({
      recipientEmail: "student@campus.edu",
      event: "COLLAB_MENTION_OR_WATCH",
    });
    expect(afterCommentCount).toBe(0);

    // 2. Two officers read C001 at version 1; Coordinator updates first (v1 -> v2)
    const officerAUpdate = await request(app)
      .patch("/api/complaints/C001")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ status: "Escalated", expected_version: 1 });
    expect(officerAUpdate.status).toBe(200);
    expect(officerAUpdate.body.version).toBe(2);

    // Watcher with status_only DOES receive notification on status change!
    const afterStatusCount = await NotificationLog.countDocuments({
      recipientEmail: "student@campus.edu",
      event: "WATCHER_STATUS_UPDATE",
    });
    expect(afterStatusCount).toBeGreaterThanOrEqual(1);

    // Officer B submits stale expected_version: 1 -> 409 Conflict with latest serverState!
    const officerBConflict = await request(app)
      .patch("/api/complaints/C001")
      .set("Authorization", `Bearer ${hod.accessToken}`)
      .send({ priority: "Low", expected_version: 1 });
    expect(officerBConflict.status).toBe(409);
    expect(officerBConflict.body.code).toBe("CONFLICT");
    expect(officerBConflict.body.serverState.version).toBe(2);
    expect(officerBConflict.body.serverState.status).toBe("Escalated");

    // Officer B retries with latest version 2 -> succeeds (v2 -> v3)
    const officerBRetry = await request(app)
      .patch("/api/complaints/C001")
      .set("Authorization", `Bearer ${hod.accessToken}`)
      .send({ priority: "High", expected_version: 2 });
    expect(officerBRetry.status).toBe(200);
    expect(officerBRetry.body.version).toBe(3);

    // Unfollow ticket
    const unwatchRes = await request(app)
      .delete("/api/collab/tickets/C001/watch")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(unwatchRes.status).toBe(200);
    expect(unwatchRes.body.watching).toBe(false);
    expect(unwatchRes.body.watchers).toHaveLength(0);
  });
});
