import crypto from "crypto";
import {
  Complaint,
  MobileDeviceToken,
  NotificationLog,
  SosLiveLocationSession,
} from "../../models";
import type { MobilePlatform, PushProvider } from "../../models/mobileModels";
import { generateNextComplaintId, nowIso, todayDate } from "../complaintHelpers";
import { broadcastEvent } from "../../utils/notifications";
import { NotFoundError, ValidationError } from "../../utils/errors";
import { dispatchWebhookEvent } from "../integrations/outboundWebhookService";

export interface CampusZoneGeo {
  zone: string;
  lat: number;
  lng: number;
  radiusMeters: number;
}

export function getCampusGeofenceConfig(): {
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  zones: CampusZoneGeo[];
} {
  const centerLat = Number(process.env.CAMPUS_GEOFENCE_LAT || 12.9716);
  const centerLng = Number(process.env.CAMPUS_GEOFENCE_LNG || 77.5946);
  const radiusMeters = Math.max(100, Number(process.env.CAMPUS_GEOFENCE_RADIUS_M || 1500));

  return {
    centerLat,
    centerLng,
    radiusMeters,
    zones: [
      { zone: "Academic Block", lat: centerLat + 0.0012, lng: centerLng + 0.0008, radiusMeters: 300 },
      { zone: "Hostel Zone", lat: centerLat - 0.0021, lng: centerLng + 0.0019, radiusMeters: 350 },
      { zone: "Central Library", lat: centerLat + 0.0004, lng: centerLng - 0.0011, radiusMeters: 220 },
      { zone: "IT & Network Center", lat: centerLat + 0.0018, lng: centerLng - 0.0014, radiusMeters: 250 },
      { zone: "Canteen & Mess", lat: centerLat - 0.0015, lng: centerLng - 0.0009, radiusMeters: 200 },
      { zone: "Main Gate & Security", lat: centerLat - 0.0032, lng: centerLng - 0.0022, radiusMeters: 250 },
    ],
  };
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function validateCampusGeofence(lat: number, lng: number) {
  const cfg = getCampusGeofenceConfig();
  const distanceMeters = haversineDistanceMeters(lat, lng, cfg.centerLat, cfg.centerLng);
  const insideCampus = distanceMeters <= cfg.radiusMeters;

  let nearestZone = "Outside Campus Perimeter";
  let minZoneDist = Number.POSITIVE_INFINITY;
  for (const z of cfg.zones) {
    const d = haversineDistanceMeters(lat, lng, z.lat, z.lng);
    if (d < minZoneDist) {
      minZoneDist = d;
      nearestZone = z.zone;
    }
  }

  return {
    insideCampus,
    distanceMeters,
    radiusMeters: cfg.radiusMeters,
    nearestZone: insideCampus ? nearestZone : `Outside Campus (${distanceMeters}m from center)`,
    nearestZoneDistanceMeters: minZoneDist,
    campusCenter: { lat: cfg.centerLat, lng: cfg.centerLng },
  };
}

export function slugifyDepartmentTopic(department: string): string {
  const slug = String(department || "general")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `dept:${slug || "general"}`;
}

export const AVAILABLE_PUSH_TOPICS = [
  { topic: "all-campus", label: "All Campus Announcements" },
  { topic: "emergency-sos", label: "Emergency SOS Broadcasts" },
  { topic: "dept:hostel-residential", label: "Hostel & Residential" },
  { topic: "dept:it-network-services", label: "IT & Network Services" },
  { topic: "dept:computer-science", label: "Computer Science" },
  { topic: "dept:administration", label: "Administration & Governance" },
  { topic: "dept:transport-logistics", label: "Transport & Shuttles" },
  { topic: "dept:library-services", label: "Central Library" },
];

export async function registerMobilePushToken(
  user: { sub: string; email: string; role: string; department: string },
  input: {
    platform: MobilePlatform;
    provider?: PushProvider;
    pushToken: string;
    deviceModel?: string;
    appVersion?: string;
    topics?: string[];
    biometricEnabled?: boolean;
  }
) {
  const provider: PushProvider =
    input.provider ||
    (input.platform === "android" ? "fcm" : input.platform === "ios" ? "apns" : "webpush");

  const defaultTopics = [
    "all-campus",
    "emergency-sos",
    slugifyDepartmentTopic(user.department),
  ];
  const topics = Array.from(new Set([...(input.topics || []), ...defaultTopics]));

  const existing = await MobileDeviceToken.findOne({ pushToken: input.pushToken });
  if (existing) {
    existing.userId = user.sub;
    existing.userEmail = user.email.toLowerCase();
    existing.userRole = user.role;
    existing.department = user.department || "General";
    existing.platform = input.platform;
    existing.provider = provider;
    existing.deviceModel = input.deviceModel || existing.deviceModel;
    existing.appVersion = input.appVersion || existing.appVersion;
    existing.topics = topics;
    if (typeof input.biometricEnabled === "boolean") {
      existing.biometricEnabled = input.biometricEnabled;
    }
    existing.enabled = true;
    existing.lastSeenAt = nowIso();
    await existing.save();
    return existing.toObject();
  }

  const created = await MobileDeviceToken.create({
    tokenId: `DEV-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
    userId: user.sub,
    userEmail: user.email.toLowerCase(),
    userRole: user.role,
    department: user.department || "General",
    platform: input.platform,
    provider,
    pushToken: input.pushToken,
    deviceModel: input.deviceModel || `${input.platform.toUpperCase()} Companion`,
    appVersion: input.appVersion || "4.14.0",
    topics,
    biometricEnabled: Boolean(input.biometricEnabled),
    enabled: true,
    lastSeenAt: nowIso(),
  });
  return created.toObject();
}

export async function updateMobilePushTopics(
  userEmail: string,
  pushToken: string,
  topics: string[]
) {
  const updated = await MobileDeviceToken.findOneAndUpdate(
    { pushToken, userEmail: userEmail.toLowerCase() },
    {
      $set: {
        topics: Array.from(new Set(topics)),
        lastSeenAt: nowIso(),
      },
    },
    { new: true }
  ).lean();
  if (!updated) throw new NotFoundError("Registered mobile push device token not found");
  return updated;
}

export async function unregisterMobilePushToken(userEmail: string, pushToken: string) {
  const updated = await MobileDeviceToken.findOneAndUpdate(
    { pushToken, userEmail: userEmail.toLowerCase() },
    { $set: { enabled: false, lastSeenAt: nowIso() } },
    { new: true }
  ).lean();
  if (!updated) throw new NotFoundError("Registered mobile push device token not found");
  return updated;
}

export async function broadcastTopicPushNotification(
  actorEmail: string,
  input: {
    topic: string;
    title: string;
    body: string;
    complaintId?: string;
    deepLink?: string;
  }
) {
  const devices = await MobileDeviceToken.find({
    enabled: true,
    topics: input.topic,
  }).lean();

  const deepLink =
    input.deepLink ||
    (input.complaintId ? `campus-cms://ticket/${input.complaintId}` : "campus-cms://home");

  const deliveredByProvider: Record<string, number> = { fcm: 0, apns: 0, webpush: 0 };
  for (const d of devices) {
    deliveredByProvider[d.provider] = (deliveredByProvider[d.provider] || 0) + 1;
    await NotificationLog.create({
      channel: "Push",
      recipientRole: d.userRole,
      recipientEmail: d.userEmail,
      event: `mobile_topic:${input.topic}`,
      ticketId: input.complaintId || "",
      subject: input.title,
      message: `${input.body} [${deepLink}]`,
      status: "Sent",
      read: false,
    });
  }

  return {
    topic: input.topic,
    title: input.title,
    deepLink,
    triggeredBy: actorEmail,
    recipientDeviceCount: devices.length,
    deliveredByProvider,
    mode:
      process.env.FCM_SERVER_KEY || process.env.APNS_KEY_ID
        ? "live_fcm_apns"
        : "sandbox_fcm_apns",
  };
}

export async function startSosLiveLocationSession(
  user: { sub: string; email: string; name: string; role: string; department: string },
  input: {
    consentGranted: boolean;
    triggerMethod?: "widget" | "shake" | "shortcut" | "manual";
    sosType?: string;
    description?: string;
    complaintId?: string;
    lat: number;
    lng: number;
    accuracyMeters?: number;
    heading?: number | null;
    speed?: number | null;
  }
) {
  if (!input.consentGranted) {
    throw new ValidationError(
      "Explicit location-sharing consent is required before transmitting live GPS coordinates to campus security"
    );
  }

  const geo = validateCampusGeofence(input.lat, input.lng);
  const ts = nowIso();
  const point = {
    lat: input.lat,
    lng: input.lng,
    accuracyMeters: input.accuracyMeters ?? 12,
    heading: input.heading ?? null,
    speed: input.speed ?? null,
    insideCampus: geo.insideCampus,
    distanceFromCampusMeters: geo.distanceMeters,
    nearestZone: geo.nearestZone,
    timestamp: ts,
  };

  let complaintId = input.complaintId || "";
  if (!complaintId) {
    complaintId = await generateNextComplaintId();
    await Complaint.create({
      complaint_id: complaintId,
      is_emergency: true,
      sos_type: input.sosType || "Security Emergency",
      student_name: user.name,
      student_id: `MOB-${user.sub.slice(-6)}`,
      student_email: user.email.toLowerCase(),
      reporter_role: user.role,
      category: "Safety & Ethics",
      department: "Campus Security & Emergency Response",
      campus_zone: geo.insideCampus ? geo.nearestZone : "Outside Campus",
      location: `${geo.nearestZone} (${input.lat.toFixed(5)}, ${input.lng.toFixed(5)})`,
      description:
        input.description ||
        `Mobile ${input.triggerMethod || "widget"} SOS triggered with live GPS sharing consent.`,
      urgency: 5,
      severity: 5,
      impact: 5,
      priority_score: 100,
      priority: "High",
      status: "Escalated",
      date_submitted: todayDate(),
      assigned_to: "Campus Security Control Room",
      sla_due_at: new Date(Date.now() + 3600 * 1000).toISOString(),
      history: [
        {
          action: `Mobile SOS (${input.triggerMethod || "widget"}) + Live GPS`,
          status: "Escalated",
          note: `Geofence: ${geo.insideCampus ? "Inside Campus" : "Outside Campus"} (${geo.distanceMeters}m)`,
          actor: user.name,
          timestamp: ts,
        },
      ],
    });
  }

  const sessionId = `SOSLOC-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const session = await SosLiveLocationSession.create({
    sessionId,
    complaintId,
    userId: user.sub,
    userEmail: user.email.toLowerCase(),
    userName: user.name,
    consentGranted: true,
    consentGrantedAt: ts,
    active: true,
    triggerMethod: input.triggerMethod || "widget",
    sosType: input.sosType || "Security Emergency",
    latestCoords: point,
    breadcrumbs: [point],
    startedAt: ts,
    stoppedAt: null,
  });

  broadcastEvent("sos:location", {
    sessionId,
    complaintId,
    userName: user.name,
    triggerMethod: session.triggerMethod,
    sosType: session.sosType,
    coords: point,
  });

  await dispatchWebhookEvent("sos.triggered", {
    sessionId,
    complaint_id: complaintId,
    triggerMethod: session.triggerMethod,
    insideCampus: geo.insideCampus,
    nearestZone: geo.nearestZone,
  });

  return {
    session: session.toObject(),
    geofence: geo,
  };
}

export async function updateSosLiveLocationSession(
  userEmail: string,
  sessionId: string,
  coords: {
    lat: number;
    lng: number;
    accuracyMeters?: number;
    heading?: number | null;
    speed?: number | null;
  }
) {
  const session = await SosLiveLocationSession.findOne({
    sessionId,
    userEmail: userEmail.toLowerCase(),
    active: true,
  });
  if (!session) throw new NotFoundError(`Active SOS live location session '${sessionId}' not found`);

  const geo = validateCampusGeofence(coords.lat, coords.lng);
  const point = {
    lat: coords.lat,
    lng: coords.lng,
    accuracyMeters: coords.accuracyMeters ?? 12,
    heading: coords.heading ?? null,
    speed: coords.speed ?? null,
    insideCampus: geo.insideCampus,
    distanceFromCampusMeters: geo.distanceMeters,
    nearestZone: geo.nearestZone,
    timestamp: nowIso(),
  };

  session.latestCoords = point;
  session.breadcrumbs.push(point);
  if (session.breadcrumbs.length > 100) {
    session.breadcrumbs = session.breadcrumbs.slice(-100);
  }
  await session.save();

  broadcastEvent("sos:location", {
    sessionId: session.sessionId,
    complaintId: session.complaintId,
    coords: point,
  });

  return { session: session.toObject(), geofence: geo };
}

export async function stopSosLiveLocationSession(
  userEmail: string,
  userRole: string,
  sessionId: string
) {
  const isStaff = ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(
    userRole
  );
  const query = isStaff ? { sessionId } : { sessionId, userEmail: userEmail.toLowerCase() };
  const session = await SosLiveLocationSession.findOne(query);
  if (!session) throw new NotFoundError(`SOS live location session '${sessionId}' not found`);

  session.active = false;
  session.stoppedAt = nowIso();
  await session.save();

  broadcastEvent("sos:location_stopped", {
    sessionId: session.sessionId,
    complaintId: session.complaintId,
    stoppedAt: session.stoppedAt,
  });

  return session.toObject();
}
