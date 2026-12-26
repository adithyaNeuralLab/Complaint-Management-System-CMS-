import crypto from "crypto";
import { Appointment, CalendarConnection, Complaint } from "../../models";
import type { CalendarProvider } from "../../models/integrationsModels";
import { encryptField } from "../security/fieldEncryptionService";
import { NotFoundError } from "../../utils/errors";
import { nowIso } from "../complaintHelpers";

function escapeIcsText(raw: string): string {
  return String(raw || "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function toIcsUtcTimestamp(dateInput: string | Date): string {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  return valid
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

export async function getOrCreateIcsConnection(userId: string, userEmail: string) {
  const normalizedEmail = userEmail.toLowerCase();
  let conn = await CalendarConnection.findOne({ userEmail: normalizedEmail, provider: "ics" });
  if (!conn) {
    conn = await CalendarConnection.create({
      userId,
      userEmail: normalizedEmail,
      provider: "ics",
      externalCalendarId: "campus-cms-ics",
      syncAppointments: true,
      syncSlaDeadlines: true,
      icsFeedToken: crypto.randomBytes(20).toString("hex"),
      status: "connected",
    });
  } else if (!conn.icsFeedToken) {
    conn.icsFeedToken = crypto.randomBytes(20).toString("hex");
    await conn.save();
  }
  return conn.toObject();
}

export async function rotateUserIcsToken(userId: string, userEmail: string) {
  const normalizedEmail = userEmail.toLowerCase();
  const newToken = crypto.randomBytes(20).toString("hex");
  const conn = await CalendarConnection.findOneAndUpdate(
    { userEmail: normalizedEmail, provider: "ics" },
    {
      $set: {
        userId,
        icsFeedToken: newToken,
        status: "connected",
      },
    },
    { upsert: true, new: true }
  );
  return conn.toObject();
}

export function buildOAuthAuthorizeUrl(
  provider: "google" | "outlook",
  userEmail: string,
  baseUrl: string
): { authorizeUrl: string; state: string; scopes: string[] } {
  const secret = process.env.JWT_SECRET || "cms-calendar-oauth-state";
  const nonce = crypto.randomBytes(8).toString("hex");
  const statePayload = `${provider}:${userEmail}:${nonce}`;
  const sig = crypto.createHmac("sha256", secret).update(statePayload).digest("hex").slice(0, 16);
  const state = Buffer.from(`${statePayload}:${sig}`).toString("base64url");
  const redirectUri = `${baseUrl}/api/integrations/calendar/oauth/callback`;

  if (provider === "google") {
    const clientId = process.env.GOOGLE_CALENDAR_CLIENT_ID || "campus-cms-google-demo-client";
    const scopes = ["https://www.googleapis.com/auth/calendar.events"];
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      scope: scopes.join(" "),
      state,
    });
    return {
      authorizeUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      state,
      scopes,
    };
  }

  const clientId = process.env.OUTLOOK_CALENDAR_CLIENT_ID || "campus-cms-outlook-demo-client";
  const scopes = ["Calendars.ReadWrite", "offline_access"];
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: scopes.join(" "),
    state,
  });
  return {
    authorizeUrl: `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`,
    state,
    scopes,
  };
}

export async function connectOAuthCalendar(input: {
  userId: string;
  userEmail: string;
  provider: "google" | "outlook";
  authCode?: string;
  externalCalendarId?: string;
  syncAppointments?: boolean;
  syncSlaDeadlines?: boolean;
}) {
  const normalizedEmail = input.userEmail.toLowerCase();
  const simulatedAccessToken = `${input.provider}_at_${crypto.randomBytes(16).toString("hex")}`;
  const simulatedRefreshToken = `${input.provider}_rt_${crypto.randomBytes(16).toString("hex")}`;
  const scope =
    input.provider === "google"
      ? "https://www.googleapis.com/auth/calendar.events"
      : "Calendars.ReadWrite offline_access";

  const conn = await CalendarConnection.findOneAndUpdate(
    { userEmail: normalizedEmail, provider: input.provider },
    {
      $set: {
        userId: input.userId,
        userEmail: normalizedEmail,
        provider: input.provider,
        externalCalendarId: input.externalCalendarId || "primary",
        syncAppointments: input.syncAppointments ?? true,
        syncSlaDeadlines: input.syncSlaDeadlines ?? true,
        oauthScope: scope,
        encryptedAccessToken: encryptField(simulatedAccessToken),
        encryptedRefreshToken: encryptField(simulatedRefreshToken),
        tokenExpiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
        status: "connected",
      },
    },
    { upsert: true, new: true }
  );

  return {
    provider: conn.provider,
    externalCalendarId: conn.externalCalendarId,
    syncAppointments: conn.syncAppointments,
    syncSlaDeadlines: conn.syncSlaDeadlines,
    oauthScope: conn.oauthScope,
    tokenStoredEncrypted: true,
    status: conn.status,
    lastSyncedAt: conn.lastSyncedAt,
    syncedEventCount: conn.syncedEventCount,
  };
}

export interface CalendarSyncEventItem {
  uid: string;
  kind: "appointment" | "sla_deadline";
  title: string;
  description: string;
  location: string;
  startIso: string;
  endIso: string;
}

export async function collectUserCalendarEvents(
  userEmail: string,
  options: { syncAppointments?: boolean; syncSlaDeadlines?: boolean } = {}
): Promise<CalendarSyncEventItem[]> {
  const email = userEmail.toLowerCase();
  const includeAppts = options.syncAppointments ?? true;
  const includeSla = options.syncSlaDeadlines ?? true;
  const items: CalendarSyncEventItem[] = [];

  if (includeAppts) {
    const appts = await Appointment.find({
      $or: [{ studentEmail: email }, { officerName: { $regex: email.split("@")[0], $options: "i" } }],
    })
      .limit(50)
      .lean();

    for (const apt of appts) {
      const slotStr = `${apt.scheduledDate || new Date().toISOString().slice(0, 10)}T10:00:00Z`;
      const start = new Date(slotStr);
      const safeStart = Number.isNaN(start.getTime()) ? new Date() : start;
      const safeEnd = new Date(safeStart.getTime() + 45 * 60 * 1000);
      items.push({
        uid: `apt-${String(apt._id)}@campus-cms`,
        kind: "appointment",
        title: `CMS Appointment: ${apt.agenda || "Grievance Hearing"} (${apt.status})`,
        description: `Complaint: ${apt.ticketId || "General"} · Officer: ${apt.officerName || "Assigned Staff"}`,
        location: apt.mode === "Video Call" ? "Online Video Call" : "Campus Governance Office",
        startIso: safeStart.toISOString(),
        endIso: safeEnd.toISOString(),
      });
    }
  }

  if (includeSla) {
    const complaints = await Complaint.find({
      status: { $ne: "Resolved" },
      sla_due_at: { $exists: true, $ne: null },
      $or: [
        { student_email: email },
        { assigned_to: { $regex: email.split("@")[0], $options: "i" } },
      ],
    })
      .limit(50)
      .lean();

    for (const c of complaints) {
      const due = new Date(c.sla_due_at || Date.now() + 24 * 3600 * 1000);
      const safeDue = Number.isNaN(due.getTime()) ? new Date() : due;
      const start = new Date(safeDue.getTime() - 30 * 60 * 1000);
      items.push({
        uid: `sla-${c.complaint_id}@campus-cms`,
        kind: "sla_deadline",
        title: `SLA Deadline [${c.priority}]: ${c.complaint_id} (${c.category})`,
        description: `${c.description.slice(0, 180)} · Status: ${c.status}`,
        location: c.location || c.campus_zone || "Campus",
        startIso: start.toISOString(),
        endIso: safeDue.toISOString(),
      });
    }
  }

  return items;
}

export async function generateIcsFeedByToken(token: string): Promise<{ ics: string; eventCount: number; userEmail: string }> {
  const conn = await CalendarConnection.findOne({ icsFeedToken: token, provider: "ics" }).lean();
  if (!conn) throw new NotFoundError("Invalid or revoked ICS feed token");

  const events = await collectUserCalendarEvents(conn.userEmail, {
    syncAppointments: conn.syncAppointments,
    syncSlaDeadlines: conn.syncSlaDeadlines,
  });

  const dtStamp = toIcsUtcTimestamp(new Date());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Campus CMS//Governance Calendar Sync v4.13//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:Campus CMS (${conn.userEmail})`,
  ];

  for (const ev of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${ev.uid}`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${toIcsUtcTimestamp(ev.startIso)}`,
      `DTEND:${toIcsUtcTimestamp(ev.endIso)}`,
      `SUMMARY:${escapeIcsText(ev.title)}`,
      `DESCRIPTION:${escapeIcsText(ev.description)}`,
      `LOCATION:${escapeIcsText(ev.location)}`,
      "BEGIN:VALARM",
      "TRIGGER:-PT30M",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText(ev.title)}`,
      "END:VALARM",
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return {
    ics: `${lines.join("\r\n")}\r\n`,
    eventCount: events.length,
    userEmail: conn.userEmail,
  };
}

export async function syncOAuthCalendarForUser(
  userEmail: string,
  provider?: CalendarProvider
) {
  const query: Record<string, unknown> = {
    userEmail: userEmail.toLowerCase(),
    provider: provider ? provider : { $in: ["google", "outlook"] },
    status: "connected",
  };
  const connections = await CalendarConnection.find(query);
  if (connections.length === 0) {
    throw new NotFoundError("No connected Google Calendar or Outlook integration found for this user");
  }

  const results = [];
  for (const conn of connections) {
    const events = await collectUserCalendarEvents(conn.userEmail, {
      syncAppointments: conn.syncAppointments,
      syncSlaDeadlines: conn.syncSlaDeadlines,
    });
    conn.lastSyncedAt = nowIso();
    conn.syncedEventCount = events.length;
    await conn.save();

    results.push({
      provider: conn.provider,
      externalCalendarId: conn.externalCalendarId,
      syncedAt: conn.lastSyncedAt,
      syncedEventCount: events.length,
      mode: process.env.CALENDAR_OAUTH_LIVE === "true" ? "live_oauth" : "sandbox_oauth",
      events,
    });
  }

  return results;
}
