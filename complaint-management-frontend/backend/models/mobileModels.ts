import mongoose, { type Model } from "mongoose";

// ===============================
// 1. NATIVE PUSH DEVICE TOKENS (FCM / APNS / WEBPUSH)
// ===============================

export type MobilePlatform = "android" | "ios" | "web";
export type PushProvider = "fcm" | "apns" | "webpush";

export interface IMobileDeviceToken {
  tokenId: string;
  userId: string;
  userEmail: string;
  userRole: string;
  department: string;
  platform: MobilePlatform;
  provider: PushProvider;
  pushToken: string;
  deviceModel: string;
  appVersion: string;
  topics: string[];
  biometricEnabled: boolean;
  enabled: boolean;
  lastSeenAt: string;
}

const mobileDeviceTokenSchema = new mongoose.Schema<IMobileDeviceToken>(
  {
    tokenId: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    userEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
    userRole: { type: String, required: true },
    department: { type: String, default: "General" },
    platform: { type: String, enum: ["android", "ios", "web"], required: true },
    provider: { type: String, enum: ["fcm", "apns", "webpush"], required: true },
    pushToken: { type: String, required: true, unique: true, trim: true },
    deviceModel: { type: String, default: "Mobile Device" },
    appVersion: { type: String, default: "4.14.0" },
    topics: { type: [String], default: [], index: true },
    biometricEnabled: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },
    lastSeenAt: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: true }
);

// ===============================
// 2. LIVE SOS LOCATION SHARING SESSIONS (EXPLICIT CONSENT)
// ===============================

export interface ISosLocationPoint {
  lat: number;
  lng: number;
  accuracyMeters: number;
  heading?: number | null;
  speed?: number | null;
  insideCampus: boolean;
  distanceFromCampusMeters: number;
  nearestZone: string;
  timestamp: string;
}

export interface ISosLiveLocationSession {
  sessionId: string;
  complaintId: string;
  userId: string;
  userEmail: string;
  userName: string;
  consentGranted: boolean;
  consentGrantedAt: string;
  active: boolean;
  triggerMethod: "widget" | "shake" | "shortcut" | "manual";
  sosType: string;
  latestCoords: ISosLocationPoint;
  breadcrumbs: ISosLocationPoint[];
  startedAt: string;
  stoppedAt: string | null;
}

const sosPointSubSchema = {
  lat: { type: Number, required: true },
  lng: { type: Number, required: true },
  accuracyMeters: { type: Number, default: 15 },
  heading: { type: Number, default: null },
  speed: { type: Number, default: null },
  insideCampus: { type: Boolean, default: true },
  distanceFromCampusMeters: { type: Number, default: 0 },
  nearestZone: { type: String, default: "Main Campus" },
  timestamp: { type: String, required: true },
};

const sosLiveLocationSessionSchema = new mongoose.Schema<ISosLiveLocationSession>(
  {
    sessionId: { type: String, required: true, unique: true },
    complaintId: { type: String, default: "", index: true },
    userId: { type: String, required: true, index: true },
    userEmail: { type: String, required: true, lowercase: true, trim: true },
    userName: { type: String, required: true },
    consentGranted: { type: Boolean, required: true },
    consentGrantedAt: { type: String, required: true },
    active: { type: Boolean, default: true, index: true },
    triggerMethod: {
      type: String,
      enum: ["widget", "shake", "shortcut", "manual"],
      default: "widget",
    },
    sosType: { type: String, default: "Security Emergency" },
    latestCoords: { type: sosPointSubSchema, required: true },
    breadcrumbs: { type: [sosPointSubSchema], default: [] },
    startedAt: { type: String, required: true },
    stoppedAt: { type: String, default: null },
  },
  { timestamps: true }
);

export const MobileDeviceToken: Model<IMobileDeviceToken> =
  (mongoose.models.MobileDeviceToken as Model<IMobileDeviceToken> | undefined) ||
  mongoose.model<IMobileDeviceToken>("MobileDeviceToken", mobileDeviceTokenSchema);

export const SosLiveLocationSession: Model<ISosLiveLocationSession> =
  (mongoose.models.SosLiveLocationSession as Model<ISosLiveLocationSession> | undefined) ||
  mongoose.model<ISosLiveLocationSession>("SosLiveLocationSession", sosLiveLocationSessionSchema);
