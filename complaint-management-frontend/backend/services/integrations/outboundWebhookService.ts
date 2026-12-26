import crypto from "crypto";
import { OutboundWebhook, WebhookDeliveryLog } from "../../models";
import { decryptField, encryptField } from "../security/fieldEncryptionService";
import { isSafeExternalUrl } from "../../utils/security";
import { NotFoundError, ValidationError } from "../../utils/errors";
import { logger } from "../../utils/logger";

export interface WebhookHttpResponse {
  ok: boolean;
  status: number;
  body: string;
}

export type WebhookHttpTransport = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; timeoutMs: number }
) => Promise<WebhookHttpResponse>;

let customTransport: WebhookHttpTransport | null = null;

export function setWebhookHttpTransport(fn: WebhookHttpTransport | null): void {
  customTransport = fn;
}

export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString("hex")}`;
}

export function signWebhookPayload(secret: string, timestamp: string, rawBody: string): string {
  const mac = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  return `sha256=${mac}`;
}

export function verifyWebhookSignature(
  secret: string,
  timestamp: string,
  rawBody: string,
  providedSignature: string
): boolean {
  if (!secret || !timestamp || !providedSignature) return false;
  const expected = signWebhookPayload(secret, timestamp, rawBody);
  const a = Buffer.from(expected);
  const b = Buffer.from(providedSignature.trim());
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function defaultHttpTransport(
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; timeoutMs: number }
): Promise<WebhookHttpResponse> {
  if (process.env.WEBHOOK_LIVE_DELIVERY !== "true") {
    return {
      ok: true,
      status: 200,
      body: JSON.stringify({
        accepted: true,
        mode: "sandbox",
        receivedSignature: init.headers["X-CMS-Signature-256"],
      }),
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs);
  try {
    const resp = await fetch(url, {
      method: init.method,
      headers: init.headers,
      body: init.body,
      signal: controller.signal,
    });
    const text = (await resp.text()).slice(0, 500);
    return { ok: resp.ok, status: resp.status, body: text };
  } finally {
    clearTimeout(timer);
  }
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function createWebhookSubscription(input: {
  name: string;
  targetUrl: string;
  events: string[];
  enabled?: boolean;
  retryPolicy?: { maxAttempts: number; backoffMs: number };
  createdBy: string;
}) {
  if (!isSafeExternalUrl(input.targetUrl)) {
    throw new ValidationError(
      "Webhook targetUrl must be a public HTTPS URL (private/localhost addresses are blocked for SSRF protection)"
    );
  }

  const rawSecret = generateWebhookSecret();
  const webhookId = `WH-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const created = await OutboundWebhook.create({
    webhookId,
    name: input.name,
    targetUrl: input.targetUrl,
    events: Array.from(new Set(input.events)),
    secretHash: crypto.createHash("sha256").update(rawSecret).digest("hex"),
    secretPreview: `${rawSecret.slice(0, 12)}...`,
    encryptedSecret: encryptField(rawSecret),
    enabled: input.enabled ?? true,
    retryPolicy: {
      maxAttempts: input.retryPolicy?.maxAttempts ?? 3,
      backoffMs: input.retryPolicy?.backoffMs ?? 500,
    },
    failureCount: 0,
    lastDeliveredAt: null,
    createdBy: input.createdBy,
  });

  return {
    webhook: {
      webhookId: created.webhookId,
      name: created.name,
      targetUrl: created.targetUrl,
      events: created.events,
      secretPreview: created.secretPreview,
      enabled: created.enabled,
      retryPolicy: created.retryPolicy,
      failureCount: created.failureCount,
      lastDeliveredAt: created.lastDeliveredAt,
      createdBy: created.createdBy,
    },
    signingSecret: rawSecret,
  };
}

export async function deliverSingleWebhook(
  webhookId: string,
  event: string,
  payload: Record<string, unknown>,
  options: { isTest?: boolean } = {}
) {
  const hook = await OutboundWebhook.findOne({ webhookId });
  if (!hook) throw new NotFoundError(`Webhook '${webhookId}' not found`);
  if (!isSafeExternalUrl(hook.targetUrl)) {
    throw new ValidationError("Webhook target URL failed SSRF validation");
  }

  const secret = decryptField(hook.encryptedSecret);
  const deliveryId = `DLV-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const envelope = {
    deliveryId,
    event,
    timestamp,
    data: payload,
  };
  const rawBody = JSON.stringify(envelope);
  const signature = signWebhookPayload(secret, timestamp, rawBody);

  const maxAttempts = Math.max(1, Math.min(5, hook.retryPolicy?.maxAttempts ?? 3));
  const baseBackoff =
    process.env.NODE_ENV === "test"
      ? Math.min(20, hook.retryPolicy?.backoffMs ?? 20)
      : Math.max(50, hook.retryPolicy?.backoffMs ?? 500);

  const transport = customTransport || defaultHttpTransport;
  let attempts = 0;
  let finalStatus: "delivered" | "dead_letter" = "dead_letter";
  let httpStatus = 0;
  let responseSnippet = "";
  let errorMessage = "";
  const startedAt = Date.now();

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attempts = attempt;
    try {
      const resp = await transport(hook.targetUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Campus-CMS-Webhook/4.13",
          "X-CMS-Event": event,
          "X-CMS-Delivery-Id": deliveryId,
          "X-CMS-Timestamp": timestamp,
          "X-CMS-Signature-256": signature,
        },
        body: rawBody,
        timeoutMs: 5000,
      });
      httpStatus = resp.status;
      responseSnippet = resp.body.slice(0, 400);
      if (resp.ok) {
        finalStatus = "delivered";
        errorMessage = "";
        break;
      }
      errorMessage = `Endpoint returned HTTP ${resp.status}`;
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : "Network delivery failure";
      httpStatus = 0;
    }

    if (attempt < maxAttempts) {
      await sleepMs(baseBackoff * attempt);
    }
  }

  const latencyMs = Math.max(1, Date.now() - startedAt);
  const logEntry = await WebhookDeliveryLog.create({
    deliveryId,
    webhookId: hook.webhookId,
    event,
    targetUrl: hook.targetUrl,
    requestPayload: envelope,
    signature,
    timestamp,
    status: finalStatus,
    httpStatus,
    attempts,
    maxAttempts,
    responseSnippet,
    latencyMs,
    isTest: Boolean(options.isTest),
    errorMessage,
    createdAtIso: new Date().toISOString(),
  });

  if (finalStatus === "delivered") {
    hook.lastDeliveredAt = new Date().toISOString();
    await hook.save();
  } else {
    hook.failureCount = (hook.failureCount || 0) + 1;
    await hook.save();
  }

  return logEntry.toObject();
}

export async function dispatchWebhookEvent(
  event: string,
  payload: Record<string, unknown>
): Promise<number> {
  try {
    const hooks = await OutboundWebhook.find({
      enabled: true,
      $or: [{ events: event }, { events: "*" }],
    }).lean();
    let count = 0;
    for (const h of hooks) {
      await deliverSingleWebhook(h.webhookId, event, payload);
      count += 1;
    }
    return count;
  } catch (err) {
    logger.warn({ err, event }, "Outbound webhook dispatch failed");
    return 0;
  }
}

export async function testFireWebhook(webhookId: string, actorEmail: string) {
  return deliverSingleWebhook(
    webhookId,
    "webhook.test",
    {
      test: true,
      triggeredBy: actorEmail,
      message: "Campus CMS HMAC-SHA256 webhook verification ping",
      sentAt: new Date().toISOString(),
    },
    { isTest: true }
  );
}
