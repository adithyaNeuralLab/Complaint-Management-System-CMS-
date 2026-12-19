import type {
  IEventChannelPrefs,
  INotificationPreferences,
  IQuietHours,
  NotificationEventType,
} from "../../models";
import {
  CHANNEL_TO_PREF_KEY,
  NOTIFICATION_EVENT_TYPES,
  type OutboundChannel,
  type PartialNotificationPreferences,
} from "./types";

const STAFF_ROLES = new Set([
  "Department Coordinator",
  "HOD",
  "Administrator",
  "Super Administrator",
]);

function buildDefaultEventChannels(
  eventType: NotificationEventType,
  isStaff: boolean
): IEventChannelPrefs {
  if (eventType === "sos_alert") {
    return { inApp: true, email: true, sms: true, whatsapp: true, webPush: true };
  }
  if (eventType === "sla_escalated" || eventType === "sla_warning") {
    return {
      inApp: true,
      email: true,
      sms: isStaff,
      whatsapp: isStaff,
      webPush: true,
    };
  }
  if (eventType === "digest") {
    return { inApp: true, email: true, sms: false, whatsapp: false, webPush: false };
  }
  return {
    inApp: true,
    email: true,
    sms: false,
    whatsapp: false,
    webPush: true,
  };
}

export function getDefaultNotificationPreferences(role = "Student"): INotificationPreferences {
  const isStaff = STAFF_ROLES.has(role);
  const channels = {} as Record<NotificationEventType, IEventChannelPrefs>;
  for (const evt of NOTIFICATION_EVENT_TYPES) {
    channels[evt] = buildDefaultEventChannels(evt, isStaff);
  }
  return {
    language: "en",
    digestMode: "instant",
    quietHours: {
      enabled: false,
      start: "22:00",
      end: "07:00",
      timezone: "Asia/Kolkata",
    },
    channels,
  };
}

export function mergeNotificationPreferences(
  existing: INotificationPreferences | undefined,
  patch: PartialNotificationPreferences | undefined,
  role = "Student"
): INotificationPreferences {
  const base = existing ? structuredClone(existing) : getDefaultNotificationPreferences(role);
  const defaults = getDefaultNotificationPreferences(role);

  const mergedChannels = {} as Record<NotificationEventType, IEventChannelPrefs>;
  for (const evt of NOTIFICATION_EVENT_TYPES) {
    mergedChannels[evt] = {
      ...defaults.channels[evt],
      ...(base.channels?.[evt] || {}),
      ...(patch?.channels?.[evt] || {}),
    };
  }

  return {
    language: patch?.language || base.language || defaults.language,
    digestMode: patch?.digestMode || base.digestMode || defaults.digestMode,
    quietHours: {
      ...defaults.quietHours,
      ...(base.quietHours || {}),
      ...(patch?.quietHours || {}),
    },
    channels: mergedChannels,
  };
}

function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || "").trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function getCurrentMinutesInTimezone(now: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone || "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const hour = Number(parts.find((p) => p.type === "hour")?.value ?? now.getUTCHours());
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? now.getUTCMinutes());
    return (hour % 24) * 60 + minute;
  } catch {
    return now.getUTCHours() * 60 + now.getUTCMinutes();
  }
}

export function isWithinQuietHours(quietHours: IQuietHours | undefined, now = new Date()): boolean {
  if (!quietHours || !quietHours.enabled) return false;
  const startMin = parseTimeToMinutes(quietHours.start);
  const endMin = parseTimeToMinutes(quietHours.end);
  if (startMin === null || endMin === null || startMin === endMin) return false;

  const currentMin = getCurrentMinutesInTimezone(now, quietHours.timezone || "Asia/Kolkata");
  if (startMin < endMin) {
    return currentMin >= startMin && currentMin < endMin;
  }
  // Overnight window (e.g., 22:00 -> 07:00)
  return currentMin >= startMin || currentMin < endMin;
}

export interface ChannelDecision {
  allow: boolean;
  reason?: string;
}

export function shouldSendChannel(
  prefs: INotificationPreferences,
  eventType: string,
  channel: OutboundChannel,
  now = new Date()
): ChannelDecision {
  // Emergency SOS always bypasses quiet hours and digest deferral
  if (eventType === "sos_alert") {
    return { allow: true };
  }

  const normalizedEvent = (NOTIFICATION_EVENT_TYPES as string[]).includes(eventType)
    ? (eventType as NotificationEventType)
    : "status_updated";

  const prefKey = CHANNEL_TO_PREF_KEY[channel];
  const eventPrefs = prefs.channels?.[normalizedEvent];
  if (eventPrefs && eventPrefs[prefKey] === false) {
    return { allow: false, reason: `User disabled ${channel} for ${normalizedEvent}` };
  }

  // Defer routine email updates into daily/weekly digest when user opted for digest mode
  if (
    channel === "Email" &&
    normalizedEvent !== "digest" &&
    normalizedEvent !== "sla_escalated" &&
    prefs.digestMode !== "instant"
  ) {
    return {
      allow: false,
      reason: `Deferred to ${prefs.digestMode} digest per user preference`,
    };
  }

  // Respect quiet hours for push/SMS/WhatsApp/Email (keep In-App feed updated silently)
  if (channel !== "In-App" && normalizedEvent !== "digest" && isWithinQuietHours(prefs.quietHours, now)) {
    return {
      allow: false,
      reason: `Suppressed during quiet hours (${prefs.quietHours.start}-${prefs.quietHours.end} ${prefs.quietHours.timezone})`,
    };
  }

  return { allow: true };
}
