import { z } from "zod";

export const registerPushTokenSchema = z.object({
  platform: z.enum(["android", "ios", "web"]),
  provider: z.enum(["fcm", "apns", "webpush"]).optional(),
  pushToken: z.string().trim().min(12).max(512),
  deviceModel: z.string().trim().max(120).optional(),
  appVersion: z.string().trim().max(40).optional(),
  topics: z.array(z.string().trim().min(2).max(80)).max(20).optional(),
  biometricEnabled: z.boolean().optional(),
});

export const unregisterPushTokenSchema = z.object({
  pushToken: z.string().trim().min(12).max(512),
});

export const updatePushTopicsSchema = z.object({
  pushToken: z.string().trim().min(12).max(512),
  topics: z.array(z.string().trim().min(2).max(80)).min(1).max(20),
});

export const broadcastTopicPushSchema = z.object({
  topic: z.string().trim().min(2).max(80),
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().min(2).max(600),
  complaintId: z.string().trim().max(40).optional(),
  deepLink: z.string().trim().max(300).optional(),
});

export const geofenceValidateSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).max(10_000).optional(),
});

export const startSosLiveLocationSchema = z.object({
  consentGranted: z.boolean(),
  triggerMethod: z.enum(["widget", "shake", "shortcut", "manual"]).optional().default("widget"),
  sosType: z.string().trim().min(2).max(100).optional().default("Security Emergency"),
  description: z.string().trim().max(1000).optional(),
  complaintId: z.string().trim().max(40).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).max(5000).optional().default(12),
  heading: z.number().min(0).max(360).nullable().optional(),
  speed: z.number().min(0).max(200).nullable().optional(),
});

export const updateSosLiveLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).max(5000).optional().default(12),
  heading: z.number().min(0).max(360).nullable().optional(),
  speed: z.number().min(0).max(200).nullable().optional(),
});

export type RegisterPushTokenDto = z.infer<typeof registerPushTokenSchema>;
export type UnregisterPushTokenDto = z.infer<typeof unregisterPushTokenSchema>;
export type UpdatePushTopicsDto = z.infer<typeof updatePushTopicsSchema>;
export type BroadcastTopicPushDto = z.infer<typeof broadcastTopicPushSchema>;
export type GeofenceValidateDto = z.infer<typeof geofenceValidateSchema>;
export type StartSosLiveLocationDto = z.infer<typeof startSosLiveLocationSchema>;
export type UpdateSosLiveLocationDto = z.infer<typeof updateSosLiveLocationSchema>;
