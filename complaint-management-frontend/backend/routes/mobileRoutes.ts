import express, { type Request, type Response } from "express";
import { MobileDeviceToken, SosLiveLocationSession } from "../models";
import { requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  broadcastTopicPushSchema,
  geofenceValidateSchema,
  registerPushTokenSchema,
  startSosLiveLocationSchema,
  unregisterPushTokenSchema,
  updatePushTopicsSchema,
  updateSosLiveLocationSchema,
  type BroadcastTopicPushDto,
  type GeofenceValidateDto,
  type RegisterPushTokenDto,
  type StartSosLiveLocationDto,
  type UnregisterPushTokenDto,
  type UpdatePushTopicsDto,
  type UpdateSosLiveLocationDto,
} from "../schemas/mobileSchemas";
import {
  AVAILABLE_PUSH_TOPICS,
  broadcastTopicPushNotification,
  getCampusGeofenceConfig,
  registerMobilePushToken,
  startSosLiveLocationSession,
  stopSosLiveLocationSession,
  unregisterMobilePushToken,
  updateMobilePushTopics,
  updateSosLiveLocationSession,
  validateCampusGeofence,
} from "../services/mobile";
import { requireAuth, requireRoles, type AuthenticatedRequest } from "../utils/security";

const router = express.Router();

const STAFF_ROLES = [
  "Department Coordinator",
  "Warden",
  "HOD",
  "Administrator",
  "Super Administrator",
];

// ===============================
// 1. MOBILE / PWA CAPABILITIES & GEOFENCE CONFIG
// ===============================

router.get("/config", (_req: Request, res: Response) => {
  res.json({
    version: "4.14.0",
    geofence: getCampusGeofenceConfig(),
    availableTopics: AVAILABLE_PUSH_TOPICS,
    deepLinkScheme: "campus-cms://",
    universalLinkHost: process.env.UNIVERSAL_LINK_HOST || "cms.campus.edu",
    quickActions: [
      { id: "sos", label: "Emergency SOS", url: "/?action=sos" },
      { id: "new_complaint", label: "New Complaint", url: "/?action=new-complaint" },
    ],
  });
});

// ===============================
// 2. NATIVE PUSH NOTIFICATIONS (FCM / APNS) & DEPARTMENT TOPICS
// ===============================

router.get(
  "/push/devices",
  requireDatabase,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const isAdmin = ["Administrator", "Super Administrator"].includes(req.user!.role);
    const query = isAdmin ? {} : { userEmail: req.user!.email.toLowerCase() };
    const devices = await MobileDeviceToken.find(query).sort({ lastSeenAt: -1 }).limit(100).lean();
    res.json({ devices, availableTopics: AVAILABLE_PUSH_TOPICS });
  }
);

router.post(
  "/push/register",
  requireDatabase,
  requireAuth,
  validate({ body: registerPushTokenSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as RegisterPushTokenDto;
    const device = await registerMobilePushToken(req.user!, body);
    res.status(201).json({ device });
  }
);

router.put(
  "/push/topics",
  requireDatabase,
  requireAuth,
  validate({ body: updatePushTopicsSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as UpdatePushTopicsDto;
    const device = await updateMobilePushTopics(req.user!.email, body.pushToken, body.topics);
    res.json({ device });
  }
);

router.delete(
  "/push/unregister",
  requireDatabase,
  requireAuth,
  validate({ body: unregisterPushTokenSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as UnregisterPushTokenDto;
    const device = await unregisterMobilePushToken(req.user!.email, body.pushToken);
    res.json({ unregistered: true, device });
  }
);

router.post(
  "/push/broadcast",
  requireDatabase,
  requireAuth,
  requireRoles(...STAFF_ROLES),
  validate({ body: broadcastTopicPushSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as BroadcastTopicPushDto;
    const result = await broadcastTopicPushNotification(req.user!.email, body);
    res.json(result);
  }
);

// ===============================
// 3. CAMPUS GEOFENCE VALIDATION
// ===============================

router.post(
  "/geofence/validate",
  validate({ body: geofenceValidateSchema }),
  (req: Request, res: Response) => {
    const body = req.body as GeofenceValidateDto;
    res.json(validateCampusGeofence(body.lat, body.lng));
  }
);

// ===============================
// 4. LIVE SOS LOCATION SHARING (EXPLICIT CONSENT)
// ===============================

router.post(
  "/sos/live-location/start",
  requireDatabase,
  requireAuth,
  validate({ body: startSosLiveLocationSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as StartSosLiveLocationDto;
    const result = await startSosLiveLocationSession(req.user!, body);
    res.status(201).json(result);
  }
);

router.patch(
  "/sos/live-location/:sessionId",
  requireDatabase,
  requireAuth,
  validate({ body: updateSosLiveLocationSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as UpdateSosLiveLocationDto;
    const result = await updateSosLiveLocationSession(
      req.user!.email,
      String(req.params.sessionId),
      body
    );
    res.json(result);
  }
);

router.post(
  "/sos/live-location/:sessionId/stop",
  requireDatabase,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const session = await stopSosLiveLocationSession(
      req.user!.email,
      req.user!.role,
      String(req.params.sessionId)
    );
    res.json({ session });
  }
);

router.get(
  "/sos/live-sessions",
  requireDatabase,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const isStaff = STAFF_ROLES.includes(req.user!.role);
    const query = isStaff
      ? { active: true }
      : { userEmail: req.user!.email.toLowerCase() };
    const sessions = await SosLiveLocationSession.find(query)
      .sort({ startedAt: -1 })
      .limit(50)
      .lean();
    res.json({ sessions });
  }
);

export default router;
