// Real-time Server-Sent Events hub + Multi-channel (Email / SMS / WhatsApp) dispatcher
import type { Request, Response } from "express";
import type { Model } from "mongoose";
import type { INotificationLog, ISystemConfig } from "../models";
import { isSafeExternalUrl } from "./security";
import { logger } from "./logger";

export interface SseClientResponse {
  writeHead: (statusCode: number, headers: Record<string, string>) => void;
  write: (chunk: string) => unknown;
  end: () => unknown;
}

export interface SseClientRequest {
  on: (event: string, listener: () => void) => unknown;
}

export interface NotificationChannelConfig {
  emailEnabled?: boolean;
  smsEnabled?: boolean;
  whatsappEnabled?: boolean;
  emailWebhookUrl?: string;
  smsGatewayUrl?: string;
  whatsappWebhookUrl?: string;
}

export interface DispatchNotificationParams {
  NotificationLog: Model<INotificationLog>;
  SystemConfig: Model<ISystemConfig>;
  event: string;
  ticketId: string;
  subject: string;
  message: string;
  recipientEmail?: string;
  recipientPhone?: string;
  recipientRole?: string;
}

// Maps response stream -> heartbeat interval handle for clean shutdown
const sseClients = new Map<SseClientResponse, ReturnType<typeof setInterval>>();

export function registerSseClient(
  req: Request | SseClientRequest,
  res: Response | SseClientResponse
): void {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });

  res.write(
    `event: connected\ndata: ${JSON.stringify({ ok: true, ts: new Date().toISOString() })}\n\n`
  );

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat\n\n`);
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 25_000);
  if (typeof heartbeat.unref === "function") heartbeat.unref();

  sseClients.set(res, heartbeat);

  req.on("close", () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
}

export function broadcastEvent(eventName: string, payload: unknown): void {
  const message = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [client, heartbeat] of sseClients.entries()) {
    try {
      client.write(message);
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(client);
    }
  }
}

export function closeAllSseClients(): number {
  let closed = 0;
  for (const [client, heartbeat] of sseClients.entries()) {
    clearInterval(heartbeat);
    try {
      client.write(
        `event: shutdown\ndata: ${JSON.stringify({ message: "Server shutting down", ts: new Date().toISOString() })}\n\n`
      );
      client.end();
      closed += 1;
    } catch {
      // Ignore already-closed socket
    }
    sseClients.delete(client);
  }
  return closed;
}

export function getActiveSseClientCount(): number {
  return sseClients.size;
}

export async function dispatchMultiChannelNotification({
  NotificationLog,
  SystemConfig,
  event,
  ticketId,
  subject,
  message,
  recipientEmail = "",
  recipientPhone = "",
  recipientRole = "All",
}: DispatchNotificationParams): Promise<unknown[]> {
  let config: { notificationChannels?: NotificationChannelConfig } | null = null;
  try {
    config = (await SystemConfig.findOne({ key: "default" }).lean()) as {
      notificationChannels?: NotificationChannelConfig;
    } | null;
  } catch {
    config = null;
  }

  const channelsConfig: NotificationChannelConfig = config?.notificationChannels || {
    emailEnabled: true,
    smsEnabled: true,
    whatsappEnabled: true,
  };

  const channels: Array<"In-App" | "Email" | "SMS" | "WhatsApp"> = ["In-App"];
  if (channelsConfig.emailEnabled) channels.push("Email");
  if (channelsConfig.smsEnabled) channels.push("SMS");
  if (channelsConfig.whatsappEnabled) channels.push("WhatsApp");

  const createdLogs: unknown[] = [];
  for (const channel of channels) {
    let status = channel === "In-App" ? "Delivered" : "Queued (Sandbox)";

    const webhookUrl =
      channel === "Email"
        ? channelsConfig.emailWebhookUrl || process.env.EMAIL_WEBHOOK_URL
        : channel === "SMS"
          ? channelsConfig.smsGatewayUrl || process.env.SMS_WEBHOOK_URL
          : channel === "WhatsApp"
            ? channelsConfig.whatsappWebhookUrl || process.env.WHATSAPP_WEBHOOK_URL
            : null;

    if (webhookUrl && isSafeExternalUrl(webhookUrl) && typeof fetch === "function") {
      try {
        const resp = await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            channel,
            event,
            ticketId,
            to: channel === "Email" ? recipientEmail : recipientPhone,
            subject,
            message,
          }),
        });
        status = resp.ok ? "Delivered" : "Webhook Failed";
      } catch (err) {
        logger.warn({ err, channel, event, ticketId }, "Webhook notification delivery failed");
        status = "Webhook Failed";
      }
    }

    try {
      const log = await NotificationLog.create({
        recipientRole,
        recipientEmail,
        recipientPhone,
        channel,
        event,
        ticketId,
        subject,
        message,
        status,
        read: false,
      });
      createdLogs.push(log);
    } catch (err) {
      logger.error({ err, channel, event, ticketId }, "Failed writing notification log");
    }
  }

  broadcastEvent("notification", {
    event,
    ticketId,
    subject,
    message,
    channels,
    timestamp: new Date().toISOString(),
  });

  return createdLogs;
}
