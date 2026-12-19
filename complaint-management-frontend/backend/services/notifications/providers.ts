import crypto from "crypto";
import nodemailer from "nodemailer";
import { isSafeExternalUrl } from "../../utils/security";
import { logger } from "../../utils/logger";
import type { IPushSubscription } from "../../models";
import type { NotificationJobPayload, ProviderDeliveryResult } from "./types";

export interface MinimalSmtpTransport {
  sendMail: (mail: {
    from?: string;
    to?: string;
    subject?: string;
    text?: string;
    html?: string;
    headers?: Record<string, string>;
  }) => Promise<{ messageId?: string }>;
}

export interface NotificationProviderOverrides {
  smtpTransport?: MinimalSmtpTransport;
  fetchImpl?: typeof fetch;
  emailSender?: (payload: NotificationJobPayload) => Promise<ProviderDeliveryResult>;
  smsSender?: (payload: NotificationJobPayload) => Promise<ProviderDeliveryResult>;
  whatsappSender?: (payload: NotificationJobPayload) => Promise<ProviderDeliveryResult>;
  webPushSender?: (payload: NotificationJobPayload) => Promise<ProviderDeliveryResult>;
}

let overrides: NotificationProviderOverrides = {};

export function setNotificationProviderOverrides(next: NotificationProviderOverrides): void {
  overrides = next;
}

export function resetNotificationProviderOverrides(): void {
  overrides = {};
}

// ===============================
// VAPID KEY MANAGEMENT (RFC 8292)
// ===============================

interface VapidKeyPair {
  publicKey: string; // base64url uncompressed 65-byte P-256 point
  privateKeyPem: string;
  subject: string;
  ephemeral: boolean;
}

let cachedVapidKeys: VapidKeyPair | null = null;

function base64UrlEncode(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function generateEphemeralVapidKeyPair(): VapidKeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const jwk = publicKey.export({ format: "jwk" }) as { x?: string; y?: string };
  const xBuf = Buffer.from(jwk.x || "", "base64url");
  const yBuf = Buffer.from(jwk.y || "", "base64url");
  const uncompressed = Buffer.concat([Buffer.from([0x04]), xBuf, yBuf]);

  return {
    publicKey: base64UrlEncode(uncompressed),
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    subject: process.env.VAPID_SUBJECT || "mailto:admin@campus.edu",
    ephemeral: true,
  };
}

export function getVapidConfig(): VapidKeyPair {
  const envPublic = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const envPrivate = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (process.env.VAPID_SUBJECT || "mailto:admin@campus.edu").trim();

  if (envPublic && envPrivate) {
    return {
      publicKey: envPublic,
      privateKeyPem: envPrivate.includes("BEGIN") ? envPrivate.replace(/\\n/g, "\n") : envPrivate,
      subject,
      ephemeral: false,
    };
  }

  if (!cachedVapidKeys) {
    cachedVapidKeys = generateEphemeralVapidKeyPair();
  }
  return cachedVapidKeys;
}

export function createVapidJwt(audienceOrigin: string, vapid: VapidKeyPair): string {
  const header = base64UrlEncode(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const payload = base64UrlEncode(
    Buffer.from(
      JSON.stringify({
        aud: audienceOrigin,
        exp,
        sub: vapid.subject,
      })
    )
  );
  const signingInput = `${header}.${payload}`;

  // Support PEM private key (generated or provided via env) or base64url raw 32-byte key
  let keyObject: crypto.KeyObject;
  if (vapid.privateKeyPem.includes("BEGIN")) {
    keyObject = crypto.createPrivateKey(vapid.privateKeyPem);
  } else {
    // Reconstruct JWK from uncompressed public key + raw private d scalar
    const pubRaw = Buffer.from(vapid.publicKey, "base64url");
    const x = base64UrlEncode(pubRaw.subarray(1, 33));
    const y = base64UrlEncode(pubRaw.subarray(33, 65));
    keyObject = crypto.createPrivateKey({
      key: { kty: "EC", crv: "P-256", x, y, d: vapid.privateKeyPem },
      format: "jwk",
    });
  }

  const sig = crypto.sign("sha256", Buffer.from(signingInput), {
    key: keyObject,
    dsaEncoding: "ieee-p1363",
  });
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

// ===============================
// 1. SMTP EMAIL VIA NODEMAILER
// ===============================

function buildSmtpTransporter(): MinimalSmtpTransport {
  if (overrides.smtpTransport) return overrides.smtpTransport;

  const host = (process.env.SMTP_HOST || "").trim();
  if (!host) {
    return nodemailer.createTransport({ jsonTransport: true });
  }

  return nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth:
      process.env.SMTP_USER && process.env.SMTP_PASS
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
  });
}

export async function sendEmailViaSmtp(
  payload: NotificationJobPayload
): Promise<ProviderDeliveryResult> {
  if (overrides.emailSender) return overrides.emailSender(payload);
  if (!payload.recipientEmail) {
    throw new Error("Recipient email address is required for SMTP delivery");
  }

  const transporter = buildSmtpTransporter();
  const from = process.env.SMTP_FROM || "Campus CMS <no-reply@campus.edu>";
  const isSandbox = !overrides.smtpTransport && !(process.env.SMTP_HOST || "").trim();

  const info = await transporter.sendMail({
    from,
    to: payload.recipientEmail,
    subject: payload.subject,
    text: payload.textBody,
    html: payload.htmlBody,
    headers: {
      "X-CMS-Delivery-Id": payload.deliveryId,
      "X-CMS-Ticket-Id": payload.ticketId,
    },
  });

  const messageId =
    typeof info?.messageId === "string" && info.messageId
      ? info.messageId
      : `smtp-${payload.deliveryId}`;

  return {
    provider: isSandbox ? "smtp-nodemailer-sandbox" : "smtp-nodemailer",
    providerMessageId: messageId,
    status: "sent",
    sandbox: isSandbox,
  };
}

// ===============================
// 2. SMS VIA TWILIO OR MSG91
// ===============================

export async function sendSmsViaProvider(
  payload: NotificationJobPayload
): Promise<ProviderDeliveryResult> {
  if (overrides.smsSender) return overrides.smsSender(payload);
  if (!payload.recipientPhone) {
    throw new Error("Recipient phone number is required for SMS delivery");
  }

  const fetchFn = overrides.fetchImpl || fetch;
  const smsProvider = (process.env.SMS_PROVIDER || "twilio").toLowerCase();

  if (smsProvider === "msg91") {
    const authKey = (process.env.MSG91_AUTH_KEY || "").trim();
    const flowId = (process.env.MSG91_FLOW_ID || "").trim();
    if (authKey && flowId) {
      const resp = await fetchFn("https://control.msg91.com/api/v5/flow/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          authkey: authKey,
        },
        body: JSON.stringify({
          flow_id: flowId,
          sender: process.env.MSG91_SENDER_ID || "CMPSMS",
          recipients: [
            {
              mobiles: payload.recipientPhone.replace(/[^\d]/g, ""),
              message: payload.smsBody,
              ticketId: payload.ticketId,
            },
          ],
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => resp.statusText);
        throw new Error(`MSG91 API error (${resp.status}): ${errText}`);
      }
      const data = (await resp.json().catch(() => ({}))) as { request_id?: string; message?: string };
      return {
        provider: "msg91",
        providerMessageId: data.request_id || data.message || `msg91-${payload.deliveryId}`,
        status: "sent",
      };
    }
  }

  // Twilio REST API
  const sid = (process.env.TWILIO_ACCOUNT_SID || "").trim();
  const token = (process.env.TWILIO_AUTH_TOKEN || "").trim();
  const fromNumber = (process.env.TWILIO_FROM_NUMBER || "").trim();

  if (sid && token && fromNumber) {
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
    const bodyParams = new URLSearchParams({
      To: payload.recipientPhone,
      From: fromNumber,
      Body: payload.smsBody,
    });
    if (process.env.NOTIFICATION_PUBLIC_BASE_URL) {
      bodyParams.set(
        "StatusCallback",
        `${process.env.NOTIFICATION_PUBLIC_BASE_URL.replace(/\/$/, "")}/api/notifications/webhooks/delivery`
      );
    }
    const resp = await fetchFn(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
      },
      body: bodyParams.toString(),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => resp.statusText);
      throw new Error(`Twilio API error (${resp.status}): ${errText}`);
    }
    const data = (await resp.json().catch(() => ({}))) as { sid?: string };
    return {
      provider: "twilio",
      providerMessageId: data.sid || `twilio-${payload.deliveryId}`,
      status: "sent",
    };
  }

  // Sandbox fallback when provider credentials aren't configured
  return {
    provider: `${smsProvider}-sandbox`,
    providerMessageId: `sms-sbx-${payload.deliveryId}`,
    status: "sent",
    sandbox: true,
  };
}

// ===============================
// 3. WHATSAPP VIA META CLOUD API
// ===============================

export async function sendWhatsAppViaCloudApi(
  payload: NotificationJobPayload
): Promise<ProviderDeliveryResult> {
  if (overrides.whatsappSender) return overrides.whatsappSender(payload);
  if (!payload.recipientPhone) {
    throw new Error("Recipient phone number is required for WhatsApp delivery");
  }

  const fetchFn = overrides.fetchImpl || fetch;
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || "").trim();
  const apiVersion = (process.env.WHATSAPP_API_VERSION || "v21.0").trim();

  if (phoneNumberId && accessToken) {
    const endpoint = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneNumberId)}/messages`;
    const toDigits = payload.recipientPhone.replace(/[^\d]/g, "");
    const resp = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: toDigits,
        type: "text",
        text: {
          preview_url: false,
          body: payload.smsBody || payload.textBody,
        },
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => resp.statusText);
      throw new Error(`WhatsApp Cloud API error (${resp.status}): ${errText}`);
    }

    const data = (await resp.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
    };
    return {
      provider: "whatsapp-cloud",
      providerMessageId: data.messages?.[0]?.id || `wa-${payload.deliveryId}`,
      status: "sent",
    };
  }

  return {
    provider: "whatsapp-cloud-sandbox",
    providerMessageId: `wa-sbx-${payload.deliveryId}`,
    status: "sent",
    sandbox: true,
  };
}

// ===============================
// 4. WEB PUSH WITH VAPID KEYS
// ===============================

async function dispatchSingleWebPush(
  sub: IPushSubscription,
  payload: NotificationJobPayload,
  vapid: VapidKeyPair,
  fetchFn: typeof fetch
): Promise<string> {
  if (!isSafeExternalUrl(sub.endpoint)) {
    throw new Error(`Blocked unsafe Web Push endpoint URL: ${sub.endpoint}`);
  }
  const origin = new URL(sub.endpoint).origin;
  const jwt = createVapidJwt(origin, vapid);
  const body = JSON.stringify({
    title: payload.pushTitle,
    body: payload.pushBody,
    ticketId: payload.ticketId,
    deliveryId: payload.deliveryId,
    eventType: payload.eventType,
  });

  const resp = await fetchFn(sub.endpoint, {
    method: "POST",
    headers: {
      TTL: "3600",
      Urgency: payload.eventType === "sos_alert" ? "high" : "normal",
      Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
      "Content-Type": "application/json",
    },
    body,
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => resp.statusText);
    throw new Error(`Web Push endpoint error (${resp.status}): ${errText}`);
  }

  return resp.headers.get("location") || `push-${payload.deliveryId}`;
}

export async function sendWebPushViaVapid(
  payload: NotificationJobPayload
): Promise<ProviderDeliveryResult> {
  if (overrides.webPushSender) return overrides.webPushSender(payload);

  const vapid = getVapidConfig();
  const subscriptions = payload.pushSubscriptions || [];
  if (subscriptions.length === 0) {
    return {
      provider: vapid.ephemeral ? "web-push-vapid-sandbox" : "web-push-vapid",
      providerMessageId: `push-nosub-${payload.deliveryId}`,
      status: "sent",
      sandbox: true,
    };
  }

  const fetchFn = overrides.fetchImpl || fetch;
  const isLiveVapid = Boolean(overrides.fetchImpl) || !vapid.ephemeral;
  if (!isLiveVapid) {
    // Still validate VAPID JWT generation works cleanly even in sandbox mode
    const origin = new URL(subscriptions[0].endpoint).origin;
    createVapidJwt(origin, vapid);
    return {
      provider: "web-push-vapid-sandbox",
      providerMessageId: `push-sbx-${payload.deliveryId}`,
      status: "sent",
      sandbox: true,
    };
  }

  let lastId = `push-${payload.deliveryId}`;
  for (const sub of subscriptions) {
    try {
      lastId = await dispatchSingleWebPush(sub, payload, vapid, fetchFn);
    } catch (err) {
      logger.warn({ err, endpoint: sub.endpoint, deliveryId: payload.deliveryId }, "Web Push delivery attempt failed");
      throw err;
    }
  }

  return {
    provider: "web-push-vapid",
    providerMessageId: lastId,
    status: "sent",
  };
}

export function getProviderReadiness() {
  const vapid = getVapidConfig();
  return {
    smtp: {
      configured: Boolean((process.env.SMTP_HOST || "").trim()),
      host: process.env.SMTP_HOST || "(sandbox JSON transport)",
    },
    sms: {
      provider: (process.env.SMS_PROVIDER || "twilio").toLowerCase(),
      configured: Boolean(
        (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER) ||
          (process.env.MSG91_AUTH_KEY && process.env.MSG91_FLOW_ID)
      ),
    },
    whatsapp: {
      configured: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN),
      apiVersion: process.env.WHATSAPP_API_VERSION || "v21.0",
    },
    webPush: {
      configured: !vapid.ephemeral,
      vapidPublicKeyPreview: `${vapid.publicKey.slice(0, 18)}...`,
    },
  };
}
