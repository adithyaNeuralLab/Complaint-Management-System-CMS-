// Real-time Server-Sent Events hub + Multi-channel (Email / SMS / WhatsApp) dispatcher
const { isSafeExternalUrl } = require("./security");

const sseClients = new Set();

function registerSseClient(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: new Date().toISOString() })}\n\n`);
  sseClients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat\n\n`);
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 25_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
}

function broadcastEvent(eventName, payload) {
  const message = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(message);
    } catch {
      sseClients.delete(client);
    }
  }
}

async function dispatchMultiChannelNotification({
  NotificationLog,
  SystemConfig,
  event,
  ticketId,
  subject,
  message,
  recipientEmail = "",
  recipientPhone = "",
  recipientRole = "All",
}) {
  let config = null;
  try {
    config = await SystemConfig.findOne({ key: "default" }).lean();
  } catch {
    config = null;
  }

  const channelsConfig = config?.notificationChannels || {
    emailEnabled: true,
    smsEnabled: true,
    whatsappEnabled: true,
  };

  const channels = ["In-App"];
  if (channelsConfig.emailEnabled) channels.push("Email");
  if (channelsConfig.smsEnabled) channels.push("SMS");
  if (channelsConfig.whatsappEnabled) channels.push("WhatsApp");

  const createdLogs = [];
  for (const channel of channels) {
    let status = channel === "In-App" ? "Delivered" : "Queued (Sandbox)";

    // Optional real webhook delivery if configured by administrator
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
      } catch {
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
      console.error("Failed writing notification log:", err.message);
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

module.exports = {
  registerSseClient,
  broadcastEvent,
  dispatchMultiChannelNotification,
};
