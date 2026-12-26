import crypto from "crypto";
import express, { type Request, type Response } from "express";
import {
  CalendarConnection,
  ChatChannelLink,
  CourseEnrollment,
  DeveloperApiKey,
  ErpConnector,
  ErpSyncRun,
  InboundEmailMessage,
  OutboundWebhook,
  User,
  WebhookDeliveryLog,
} from "../models";
import type { ChatBotChannel } from "../models/integrationsModels";
import { requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  calendarConnectSchema,
  calendarSyncRunSchema,
  chatBotTestMessageSchema,
  chatChannelParamSchema,
  createApiKeySchema,
  createErpConnectorSchema,
  createOutboundWebhookSchema,
  icsTokenParamSchema,
  imapSyncSchema,
  inboundEmailSchema,
  resolveErpConflictSchema,
  runErpSyncSchema,
  scimCreateUserSchema,
  updateOutboundWebhookSchema,
  type CalendarConnectDto,
  type ChatBotTestMessageDto,
  type CreateApiKeyDto,
  type CreateErpConnectorDto,
  type CreateOutboundWebhookDto,
  type ImapSyncDto,
  type InboundEmailDto,
  type ResolveErpConflictDto,
  type RunErpSyncDto,
  type ScimCreateUserDto,
  type UpdateOutboundWebhookDto,
} from "../schemas/integrationsSchemas";
import {
  API_KEY_SCOPES,
  WEBHOOK_EVENT_CATALOGUE,
  buildOAuthAuthorizeUrl,
  connectOAuthCalendar,
  createDeveloperApiKey,
  createOrUpdateErpConnector,
  createWebhookSubscription,
  generateIcsFeedByToken,
  generateSdkSnippetsFromOpenApi,
  getDeveloperUsageDashboard,
  getOrCreateIcsConnection,
  normalizeChannelPayload,
  processInboundChatBotMessage,
  processInboundEmailToTicket,
  pushTicketUpdateToSubscribedBots,
  resolveErpSyncConflict,
  rotateUserIcsToken,
  runDueScheduledErpSyncs,
  runErpSync,
  syncImapMailboxBatch,
  syncOAuthCalendarForUser,
  testFireWebhook,
  verifyChannelWebhookSignature,
} from "../services/integrations";
import { AuthError, NotFoundError, ValidationError } from "../utils/errors";
import {
  authenticateOptional,
  hashPassword,
  isSafeExternalUrl,
  requireAuth,
  requireRoles,
  type AuthenticatedRequest,
} from "../utils/security";

const router = express.Router();

const ADMIN_ROLES = ["Administrator", "Super Administrator"];
const STAFF_ROLES = ["Department Coordinator", "HOD", "Administrator", "Super Administrator"];

interface RawBodyRequest extends Request {
  rawBody?: string;
}

function getBaseUrl(req: Request): string {
  return `${req.protocol}://${req.get("host")}`;
}

function verifyScimAuth(req: AuthenticatedRequest): void {
  if (req.user && ADMIN_ROLES.includes(req.user.role)) return;
  const expected = process.env.SCIM_BEARER_TOKEN || "cms-scim-dev-token";
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) throw new AuthError("SCIM Bearer token or Admin JWT required");
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AuthError("Invalid SCIM Bearer token");
  }
}

// ===============================
// 1. CHAT-CHANNEL BOTS (TELEGRAM, SLACK, TEAMS, WHATSAPP)
// ===============================

router.get("/bots/status", requireDatabase, requireAuth, async (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const links = await ChatChannelLink.find({}).sort({ lastInteractionAt: -1 }).limit(50).lean();
  res.json({
    channels: [
      {
        channel: "telegram",
        label: "Telegram Bot API",
        webhookUrl: `${baseUrl}/api/integrations/bots/telegram/webhook`,
        authHeader: "X-Telegram-Bot-Api-Secret-Token",
        configured: Boolean(process.env.TELEGRAM_WEBHOOK_SECRET),
        connectedUsers: links.filter((l) => l.channel === "telegram").length,
      },
      {
        channel: "slack",
        label: "Slack Events & Slash Bot",
        webhookUrl: `${baseUrl}/api/integrations/bots/slack/webhook`,
        authHeader: "X-Slack-Signature + X-Slack-Request-Timestamp (HMAC-SHA256)",
        configured: Boolean(process.env.SLACK_SIGNING_SECRET),
        connectedUsers: links.filter((l) => l.channel === "slack").length,
      },
      {
        channel: "teams",
        label: "Microsoft Teams Outgoing Webhook / Bot",
        webhookUrl: `${baseUrl}/api/integrations/bots/teams/webhook`,
        authHeader: "Authorization: HMAC <base64> or X-Teams-Webhook-Secret",
        configured: Boolean(process.env.TEAMS_BOT_SECRET),
        connectedUsers: links.filter((l) => l.channel === "teams").length,
      },
      {
        channel: "whatsapp",
        label: "WhatsApp Cloud API Bot",
        webhookUrl: `${baseUrl}/api/integrations/bots/whatsapp/webhook`,
        authHeader: "X-Hub-Signature-256 (HMAC-SHA256) + GET verify challenge",
        configured: Boolean(process.env.WHATSAPP_APP_SECRET),
        connectedUsers: links.filter((l) => l.channel === "whatsapp").length,
      },
    ],
    links,
  });
});

// WhatsApp Cloud API GET webhook verification challenge
router.get("/bots/whatsapp/webhook", (req: Request, res: Response) => {
  const url = new URL(req.originalUrl || req.url, "http://localhost");
  const mode = url.searchParams.get("hub.mode") || String(req.query.hub_mode || "");
  const token = url.searchParams.get("hub.verify_token") || String(req.query.hub_verify_token || "");
  const challenge = url.searchParams.get("hub.challenge") || String(req.query.hub_challenge || "");
  const expected = process.env.WHATSAPP_VERIFY_TOKEN || "cms-whatsapp-verify-token";
  if (mode === "subscribe" && token === expected && challenge) {
    res.status(200).type("text/plain").send(challenge);
    return;
  }
  throw new AuthError("Invalid WhatsApp webhook verification token");
});

// Signed webhook receiver for telegram, slack, teams, whatsapp
router.post(
  "/bots/:channel/webhook",
  requireDatabase,
  validate({ params: chatChannelParamSchema }),
  async (req: RawBodyRequest, res: Response) => {
    const channel = req.params.channel as ChatBotChannel;
    const rawBody = req.rawBody ?? JSON.stringify(req.body || {});
    verifyChannelWebhookSignature(channel, req.headers, rawBody);

    const normalized = normalizeChannelPayload(channel, (req.body || {}) as Record<string, unknown>);
    if (normalized.challenge) {
      res.status(200).json({ challenge: normalized.challenge });
      return;
    }

    const result = await processInboundChatBotMessage(normalized);
    res.status(200).json(result);
  }
);

// Authenticated in-app simulator for admins/staff/users testing bot workflows
router.post(
  "/bots/simulate",
  requireDatabase,
  requireAuth,
  validate({ body: chatBotTestMessageSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as ChatBotTestMessageDto;
    const result = await processInboundChatBotMessage({
      channel: body.channel,
      externalUserId: body.externalUserId || `sim-${req.user?.sub || "user"}`,
      externalChatId: body.externalChatId || `chat-${body.channel}-demo`,
      displayName: body.displayName || req.user?.name || "Campus User",
      linkedUserEmail: body.linkedUserEmail || req.user?.email || "",
      text: body.text,
    });
    res.status(200).json(result);
  }
);

router.post(
  "/bots/notify/:complaintId",
  requireDatabase,
  requireAuth,
  requireRoles(...STAFF_ROLES),
  async (req: Request, res: Response) => {
    const complaintId = String(req.params.complaintId || "").toUpperCase();
    const status = String((req.body as { status?: string })?.status || "Updated");
    const note = String((req.body as { note?: string })?.note || "");
    const notified = await pushTicketUpdateToSubscribedBots(complaintId, status, note);
    res.json({ complaintId, notified });
  }
);

// ===============================
// 2. CALENDAR SYNC (GOOGLE / OUTLOOK OAUTH + PER-USER ICS FEED)
// ===============================

router.get("/calendar/status", requireDatabase, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.sub;
  const userEmail = req.user!.email;
  const baseUrl = getBaseUrl(req);

  const icsConn = await getOrCreateIcsConnection(userId, userEmail);
  const oauthConns = await CalendarConnection.find(
    { userEmail: userEmail.toLowerCase(), provider: { $in: ["google", "outlook"] } },
    { encryptedAccessToken: 0, encryptedRefreshToken: 0 }
  ).lean();

  res.json({
    icsFeedUrl: `${baseUrl}/api/integrations/calendar/ics/${icsConn.icsFeedToken}`,
    icsFeedToken: icsConn.icsFeedToken,
    oauthAuthorizeUrls: {
      google: buildOAuthAuthorizeUrl("google", userEmail, baseUrl),
      outlook: buildOAuthAuthorizeUrl("outlook", userEmail, baseUrl),
    },
    connections: oauthConns,
  });
});

router.post("/calendar/ics/rotate", requireDatabase, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const updated = await rotateUserIcsToken(req.user!.sub, req.user!.email);
  res.json({
    icsFeedToken: updated.icsFeedToken,
    icsFeedUrl: `${getBaseUrl(req)}/api/integrations/calendar/ics/${updated.icsFeedToken}`,
  });
});

router.get(
  "/calendar/ics/:token",
  requireDatabase,
  validate({ params: icsTokenParamSchema }),
  async (req: Request, res: Response) => {
    const { ics, eventCount } = await generateIcsFeedByToken(String(req.params.token));
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="campus-cms-schedule.ics"');
    res.setHeader("X-CMS-Event-Count", String(eventCount));
    res.status(200).send(ics);
  }
);

router.post(
  "/calendar/connect",
  requireDatabase,
  requireAuth,
  validate({ body: calendarConnectSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as CalendarConnectDto;
    const connection = await connectOAuthCalendar({
      userId: req.user!.sub,
      userEmail: req.user!.email,
      provider: body.provider,
      authCode: body.authCode,
      externalCalendarId: body.externalCalendarId,
      syncAppointments: body.syncAppointments,
      syncSlaDeadlines: body.syncSlaDeadlines,
    });
    res.status(201).json({ connection });
  }
);

router.post(
  "/calendar/sync",
  requireDatabase,
  requireAuth,
  validate({ body: calendarSyncRunSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const provider = (req.body as { provider?: "google" | "outlook" })?.provider;
    const results = await syncOAuthCalendarForUser(req.user!.email, provider);
    res.json({ synced: results });
  }
);

router.delete("/calendar/connect/:provider", requireDatabase, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const rawProvider = String(req.params.provider || "");
  if (rawProvider !== "google" && rawProvider !== "outlook") {
    throw new ValidationError("Provider must be 'google' or 'outlook'");
  }
  const provider: "google" | "outlook" = rawProvider;
  await CalendarConnection.deleteOne({ userEmail: req.user!.email.toLowerCase(), provider });
  res.json({ disconnected: provider });
});

// ===============================
// 3. ERP / LMS CONNECTORS & SCIM 2.0
// ===============================

router.get(
  "/erp/connectors",
  requireDatabase,
  requireAuth,
  requireRoles(...STAFF_ROLES),
  async (_req: Request, res: Response) => {
    const [connectors, recentRuns, enrollments] = await Promise.all([
      ErpConnector.find({}, { encryptedCredential: 0 }).sort({ connectorId: 1 }).lean(),
      ErpSyncRun.find({}).sort({ startedAt: -1 }).limit(20).lean(),
      CourseEnrollment.find({}).sort({ syncedAt: -1 }).limit(50).lean(),
    ]);
    res.json({ connectors, recentRuns, enrollments });
  }
);

router.post(
  "/erp/connectors",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  validate({ body: createErpConnectorSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as CreateErpConnectorDto;
    const connector = await createOrUpdateErpConnector({
      ...body,
      createdBy: req.user!.email,
    });
    res.status(201).json({ connector });
  }
);

router.post(
  "/erp/connectors/:connectorId/sync",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  validate({ body: runErpSyncSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as RunErpSyncDto;
    const run = await runErpSync(String(req.params.connectorId), body);
    res.status(200).json({ run });
  }
);

router.post(
  "/erp/run-scheduled",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  async (_req: Request, res: Response) => {
    const executed = await runDueScheduledErpSyncs();
    res.json({ executed });
  }
);

router.post(
  "/erp/runs/:runId/conflicts/:conflictId/resolve",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  validate({ body: resolveErpConflictSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as ResolveErpConflictDto;
    const run = await resolveErpSyncConflict(
      String(req.params.runId),
      String(req.params.conflictId),
      body.resolution,
      req.user!.email
    );
    res.json({ run });
  }
);

// SCIM 2.0 User Provisioning Endpoints (RFC 7644)
router.get(
  "/scim/v2/Users",
  requireDatabase,
  authenticateOptional,
  async (req: AuthenticatedRequest, res: Response) => {
    verifyScimAuth(req);
    const users = await User.find({}, { passwordHash: 0, refreshTokens: 0, twoFactorSecret: 0 })
      .sort({ email: 1 })
      .limit(200)
      .lean();
    res.status(200).json({
      schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
      totalResults: users.length,
      startIndex: 1,
      itemsPerPage: users.length,
      Resources: users.map((u) => ({
        schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
        id: String(u._id),
        externalId: u.studentOrStaffId || "",
        userName: u.email,
        displayName: u.name,
        active: u.isAvailable !== false,
        emails: [{ value: u.email, primary: true }],
        roles: [{ value: u.role }],
        "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User": {
          department: u.department,
          employeeNumber: u.studentOrStaffId || "",
        },
      })),
    });
  }
);

router.post(
  "/scim/v2/Users",
  requireDatabase,
  authenticateOptional,
  validate({ body: scimCreateUserSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    verifyScimAuth(req);
    const body = req.body as ScimCreateUserDto;
    const email = body.userName.toLowerCase();
    const displayName =
      body.displayName ||
      body.name?.formatted ||
      [body.name?.givenName, body.name?.familyName].filter(Boolean).join(" ") ||
      email.split("@")[0];
    const enterprise = body["urn:ietf:params:scim:schemas:extension:enterprise:2.0:User"];
    const department = enterprise?.department || "General";
    const externalId = body.externalId || enterprise?.employeeNumber || `SCIM-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const rawRole = body.roles?.[0]?.value || "Student";
    const safeRole = ["Administrator", "Super Administrator"].includes(rawRole) ? "Student" : rawRole;

    const user = await User.findOneAndUpdate(
      { email },
      {
        $set: {
          name: displayName,
          department,
          studentOrStaffId: externalId,
          isAvailable: body.active ?? true,
        },
        $setOnInsert: {
          passwordHash: hashPassword(crypto.randomBytes(12).toString("hex")),
          role: safeRole,
        },
      },
      { upsert: true, new: true }
    ).lean();

    res.status(201).json({
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
      id: String(user._id),
      externalId: user.studentOrStaffId,
      userName: user.email,
      displayName: user.name,
      active: user.isAvailable,
      roles: [{ value: user.role }],
    });
  }
);

// ===============================
// 4. OUTBOUND WEBHOOKS (HMAC-SHA256, RETRY, LOGS, TEST-FIRE)
// ===============================

router.get("/webhooks/catalogue", (_req: Request, res: Response) => {
  res.json({ events: WEBHOOK_EVENT_CATALOGUE });
});

router.get(
  "/webhooks",
  requireDatabase,
  requireAuth,
  requireRoles(...STAFF_ROLES),
  async (_req: Request, res: Response) => {
    const [webhooks, logs] = await Promise.all([
      OutboundWebhook.find({}, { encryptedSecret: 0, secretHash: 0 }).sort({ createdAt: -1 }).lean(),
      WebhookDeliveryLog.find({}).sort({ createdAtIso: -1 }).limit(50).lean(),
    ]);
    res.json({ webhooks, logs, eventCatalogue: WEBHOOK_EVENT_CATALOGUE });
  }
);

router.post(
  "/webhooks",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  validate({ body: createOutboundWebhookSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as CreateOutboundWebhookDto;
    const result = await createWebhookSubscription({
      ...body,
      createdBy: req.user!.email,
    });
    res.status(201).json(result);
  }
);

router.patch(
  "/webhooks/:webhookId",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  validate({ body: updateOutboundWebhookSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as UpdateOutboundWebhookDto;
    if (body.targetUrl && !isSafeExternalUrl(body.targetUrl)) {
      throw new ValidationError("Webhook targetUrl must be a public HTTPS URL");
    }
    const webhookId = String(req.params.webhookId);
    const updated = await OutboundWebhook.findOneAndUpdate(
      { webhookId },
      { $set: body },
      { new: true, projection: { encryptedSecret: 0, secretHash: 0 } }
    ).lean();
    if (!updated) throw new NotFoundError(`Webhook '${webhookId}' not found`);
    res.json({ webhook: updated });
  }
);

router.delete(
  "/webhooks/:webhookId",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const webhookId = String(req.params.webhookId);
    const deleted = await OutboundWebhook.findOneAndDelete({ webhookId }).lean();
    if (!deleted) throw new NotFoundError(`Webhook '${webhookId}' not found`);
    res.json({ deleted: deleted.webhookId });
  }
);

router.post(
  "/webhooks/:webhookId/test",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  async (req: AuthenticatedRequest, res: Response) => {
    const delivery = await testFireWebhook(String(req.params.webhookId), req.user!.email);
    res.json({ delivery });
  }
);

// ===============================
// 5. PUBLIC DEVELOPER API KEY MANAGEMENT, USAGE & OPENAPI SDK SNIPPETS
// ===============================

router.get("/developer/scopes", (_req: Request, res: Response) => {
  res.json({ scopes: API_KEY_SCOPES });
});

router.get(
  "/developer/usage",
  requireDatabase,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const dashboard = await getDeveloperUsageDashboard(isAdmin ? undefined : req.user!.email);
    res.json({ ...dashboard, availableScopes: API_KEY_SCOPES });
  }
);

router.post(
  "/developer/keys",
  requireDatabase,
  requireAuth,
  validate({ body: createApiKeySchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as CreateApiKeyDto;
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const restrictedScopes = ["webhooks:manage", "erp:sync"];
    if (!isAdmin && body.scopes.some((s) => restrictedScopes.includes(s))) {
      throw new ValidationError("Only Administrators can mint keys with webhooks:manage or erp:sync scopes");
    }
    const created = await createDeveloperApiKey({
      name: body.name,
      ownerUserId: req.user!.sub,
      ownerEmail: req.user!.email,
      ownerRole: req.user!.role,
      scopes: body.scopes,
      rateLimitPerMin: body.rateLimitPerMin,
      expiresInDays: body.expiresInDays,
    });
    res.status(201).json(created);
  }
);

router.delete(
  "/developer/keys/:keyId",
  requireDatabase,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const keyId = String(req.params.keyId);
    const query = isAdmin
      ? { keyId }
      : { keyId, ownerEmail: req.user!.email.toLowerCase() };
    const updated = await DeveloperApiKey.findOneAndUpdate(
      query,
      { $set: { enabled: false } },
      { new: true, projection: { keyHash: 0 } }
    ).lean();
    if (!updated) throw new NotFoundError(`API key '${keyId}' not found`);
    res.json({ revoked: updated.keyId, apiKey: updated });
  }
);

router.get("/developer/sdk-snippets", (req: Request, res: Response) => {
  res.json(generateSdkSnippetsFromOpenApi(getBaseUrl(req)));
});

// ===============================
// 6. EMAIL-TO-TICKET (INBOUND WEBHOOK + IMAP SYNC)
// ===============================

router.get(
  "/email/logs",
  requireDatabase,
  requireAuth,
  requireRoles(...STAFF_ROLES),
  async (req: Request, res: Response) => {
    const logs = await InboundEmailMessage.find({}).sort({ receivedAt: -1 }).limit(50).lean();
    res.json({
      inboundWebhookUrl: `${getBaseUrl(req)}/api/integrations/email/inbound`,
      imapConfig: {
        host: process.env.IMAP_HOST || "imap.campus.example.edu",
        port: Number(process.env.IMAP_PORT || 993),
        mailbox: process.env.IMAP_MAILBOX || "INBOX",
        liveEnabled: process.env.IMAP_LIVE_POLL === "true",
      },
      logs,
    });
  }
);

// Inbound email webhook (SendGrid/Mailgun/Postmark/generic) — accepts shared secret OR Admin JWT
router.post(
  "/email/inbound",
  requireDatabase,
  authenticateOptional,
  validate({ body: inboundEmailSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const expectedSecret = process.env.INBOUND_EMAIL_WEBHOOK_SECRET || "cms-email-inbound-dev-secret";
    const provided = String(req.headers["x-email-webhook-secret"] || "");
    const hasAdminJwt = Boolean(req.user && STAFF_ROLES.includes(req.user.role));
    if (!hasAdminJwt) {
      const a = Buffer.from(provided);
      const b = Buffer.from(expectedSecret);
      if (!provided || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        throw new AuthError("Invalid X-Email-Webhook-Secret header");
      }
    }
    const result = await processInboundEmailToTicket(req.body as InboundEmailDto);
    res.status(result.action === "created_ticket" ? 201 : 200).json(result);
  }
);

router.post(
  "/email/imap/sync",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  validate({ body: imapSyncSchema }),
  async (req: Request, res: Response) => {
    const result = await syncImapMailboxBatch(req.body as ImapSyncDto);
    res.json(result);
  }
);

export default router;
