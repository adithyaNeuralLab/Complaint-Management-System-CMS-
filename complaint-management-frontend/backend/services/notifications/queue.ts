import crypto from "crypto";
import { Queue, Worker, type Job } from "bullmq";
import IORedis from "ioredis";
import {
  NotificationDeadLetter,
  NotificationDeliveryLog,
  NotificationLog,
  type INotificationDeadLetter,
} from "../../models";
import { broadcastEvent } from "../../utils/notifications";
import { logger } from "../../utils/logger";
import {
  getProviderReadiness,
  sendEmailViaSmtp,
  sendSmsViaProvider,
  sendWebPushViaVapid,
  sendWhatsAppViaCloudApi,
} from "./providers";
import type { NotificationJobPayload, ProviderDeliveryResult } from "./types";

const QUEUE_NAME = "notifications-outbound";
const DEFAULT_MAX_ATTEMPTS = Math.max(1, Number(process.env.NOTIFICATION_MAX_ATTEMPTS || 3));
const DEFAULT_RETRY_BASE_MS = Math.max(
  5,
  Number(process.env.NOTIFICATION_RETRY_BASE_MS || (process.env.NODE_ENV === "test" ? 15 : 1000))
);

let redisConnection: IORedis | null = null;
let bullQueue: Queue<NotificationJobPayload> | null = null;
let bullWorker: Worker<NotificationJobPayload> | null = null;
let queueMode: "bullmq" | "in-memory" = "in-memory";

// In-process fallback tracking
let inProcessActive = 0;
let inProcessCompleted = 0;
let inProcessFailed = 0;
const pendingFallbackTasks = new Set<Promise<void>>();

export async function deliverNotificationPayload(
  payload: NotificationJobPayload
): Promise<ProviderDeliveryResult> {
  switch (payload.channel) {
    case "In-App": {
      await NotificationLog.create({
        recipientRole: payload.recipientRole,
        recipientEmail: payload.recipientEmail,
        recipientPhone: payload.recipientPhone,
        channel: "In-App",
        event: payload.eventType,
        ticketId: payload.ticketId,
        subject: payload.subject,
        message: payload.textBody,
        status: "Delivered",
        read: false,
      });
      broadcastEvent("notification", {
        event: payload.eventType,
        ticketId: payload.ticketId,
        subject: payload.subject,
        message: payload.textBody,
        channel: "In-App",
        deliveryId: payload.deliveryId,
        timestamp: new Date().toISOString(),
      });
      return {
        provider: "sse-in-app",
        providerMessageId: `inapp-${payload.deliveryId}`,
        status: "delivered",
      };
    }
    case "Email":
      return sendEmailViaSmtp(payload);
    case "SMS":
      return sendSmsViaProvider(payload);
    case "WhatsApp":
      return sendWhatsAppViaCloudApi(payload);
    case "WebPush":
      return sendWebPushViaVapid(payload);
    default:
      throw new Error(`Unsupported notification channel: ${String(payload.channel)}`);
  }
}

async function markDeliverySuccess(
  payload: NotificationJobPayload,
  result: ProviderDeliveryResult,
  attempts: number
): Promise<void> {
  const now = new Date();
  await NotificationDeliveryLog.findOneAndUpdate(
    { deliveryId: payload.deliveryId },
    {
      $set: {
        provider: result.provider,
        providerMessageId: result.providerMessageId,
        status: result.status,
        attempts,
        lastError: "",
        sentAt: now,
        deliveredAt: result.status === "delivered" ? now : null,
      },
    }
  ).catch((err) => {
    logger.warn({ err, deliveryId: payload.deliveryId }, "Failed updating delivery log on success");
  });
}

async function moveJobToDeadLetter(
  jobId: string,
  payload: NotificationJobPayload,
  attemptsMade: number,
  err: unknown
): Promise<INotificationDeadLetter> {
  const message = err instanceof Error ? err.message : String(err || "Unknown delivery failure");
  const stack = err instanceof Error && err.stack ? err.stack.slice(0, 1500) : "";
  const now = new Date();

  await NotificationDeliveryLog.findOneAndUpdate(
    { deliveryId: payload.deliveryId },
    {
      $set: {
        status: "failed",
        attempts: attemptsMade,
        lastError: message,
        failedAt: now,
      },
    }
  ).catch((dbErr) => {
    logger.warn({ dbErr, deliveryId: payload.deliveryId }, "Failed updating delivery log on DLQ");
  });

  const dlqId = `DLQ-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const dlqDoc = await NotificationDeadLetter.create({
    dlqId,
    originalJobId: jobId,
    deliveryId: payload.deliveryId,
    queueName: QUEUE_NAME,
    channel: payload.channel,
    eventType: payload.eventType,
    recipientEmail: payload.recipientEmail,
    recipientPhone: payload.recipientPhone,
    ticketId: payload.ticketId,
    payload: payload as unknown as Record<string, unknown>,
    attemptsMade,
    lastError: message,
    stack,
    status: "failed",
    failedAt: now,
  });

  logger.error(
    { dlqId, jobId, deliveryId: payload.deliveryId, channel: payload.channel, attemptsMade, error: message },
    "Notification job exhausted retries and moved to Dead-Letter Queue"
  );

  return dlqDoc.toObject();
}

export function initNotificationQueue(): "bullmq" | "in-memory" {
  const redisUrl = (process.env.REDIS_URL || "").trim();
  if (!redisUrl || process.env.DISABLE_REDIS_QUEUE === "true") {
    queueMode = "in-memory";
    return queueMode;
  }

  if (bullQueue && bullWorker) {
    queueMode = "bullmq";
    return queueMode;
  }

  try {
    redisConnection = new IORedis(redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: true,
    });

    redisConnection.on("error", (err) => {
      logger.warn({ err }, "Redis connection error in notification queue; keeping fallback ready");
    });

    const bullConnection = { url: redisUrl };

    bullQueue = new Queue<NotificationJobPayload>(QUEUE_NAME, {
      connection: bullConnection,
      defaultJobOptions: {
        attempts: DEFAULT_MAX_ATTEMPTS,
        backoff: {
          type: "exponential",
          delay: DEFAULT_RETRY_BASE_MS,
        },
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    });

    bullWorker = new Worker<NotificationJobPayload>(
      QUEUE_NAME,
      async (job: Job<NotificationJobPayload>) => {
        const result = await deliverNotificationPayload(job.data);
        await markDeliverySuccess(job.data, result, job.attemptsMade + 1);
        return result;
      },
      {
        connection: bullConnection,
        concurrency: Math.max(1, Number(process.env.NOTIFICATION_WORKER_CONCURRENCY || 5)),
      }
    );

    bullWorker.on("failed", (job, err) => {
      if (!job) return;
      const maxAttempts = job.opts.attempts || DEFAULT_MAX_ATTEMPTS;
      if (job.attemptsMade >= maxAttempts) {
        void moveJobToDeadLetter(String(job.id || job.data.deliveryId), job.data, job.attemptsMade, err);
      }
    });

    queueMode = "bullmq";
    logger.info({ queue: QUEUE_NAME }, "BullMQ + Redis notification queue initialized");
    return queueMode;
  } catch (err) {
    logger.warn({ err }, "Failed to initialize BullMQ/Redis; falling back to in-process notification queue");
    queueMode = "in-memory";
    return queueMode;
  }
}

export function getNotificationQueueMode(): "bullmq" | "in-memory" {
  return queueMode;
}

async function sleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (typeof timer.unref === "function") timer.unref();
  });
}

async function runInProcessWithRetries(
  jobId: string,
  payload: NotificationJobPayload,
  maxAttempts: number,
  retryBaseMs: number
): Promise<{ ok: boolean; attempts: number; result?: ProviderDeliveryResult; error?: string }> {
  inProcessActive += 1;
  let lastErr: unknown = null;
  try {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await NotificationDeliveryLog.findOneAndUpdate(
          { deliveryId: payload.deliveryId },
          { $set: { attempts: attempt } }
        ).catch(() => {});

        const result = await deliverNotificationPayload(payload);
        await markDeliverySuccess(payload, result, attempt);
        inProcessCompleted += 1;
        return { ok: true, attempts: attempt, result };
      } catch (err) {
        lastErr = err;
        logger.warn(
          { jobId, deliveryId: payload.deliveryId, channel: payload.channel, attempt, maxAttempts, err },
          "Notification delivery attempt failed"
        );
        if (attempt < maxAttempts) {
          const delayMs = retryBaseMs * 2 ** (attempt - 1);
          await sleep(delayMs);
        }
      }
    }

    inProcessFailed += 1;
    await moveJobToDeadLetter(jobId, payload, maxAttempts, lastErr);
    return {
      ok: false,
      attempts: maxAttempts,
      error: lastErr instanceof Error ? lastErr.message : String(lastErr),
    };
  } finally {
    inProcessActive = Math.max(0, inProcessActive - 1);
  }
}

export interface EnqueueJobOptions {
  maxAttempts?: number;
  retryBaseMs?: number;
  awaitCompletion?: boolean;
}

export async function enqueueNotificationJob(
  payload: NotificationJobPayload,
  options: EnqueueJobOptions = {}
): Promise<{ jobId: string; queueMode: "bullmq" | "in-memory"; ok?: boolean }> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const retryBaseMs = Math.max(5, options.retryBaseMs ?? DEFAULT_RETRY_BASE_MS);

  if (queueMode === "bullmq" && bullQueue) {
    try {
      const job = await bullQueue.add(payload.eventType, payload, {
        attempts: maxAttempts,
        backoff: { type: "exponential", delay: retryBaseMs },
      });
      const jobId = String(job.id || `bmq-${payload.deliveryId}`);
      await NotificationDeliveryLog.findOneAndUpdate(
        { deliveryId: payload.deliveryId },
        { $set: { jobId, queueMode: "bullmq", maxAttempts } }
      ).catch(() => {});
      return { jobId, queueMode: "bullmq" };
    } catch (err) {
      logger.warn({ err }, "BullMQ enqueue failed; executing via in-process fallback");
    }
  }

  const jobId = `mem-${crypto.randomBytes(4).toString("hex")}`;
  await NotificationDeliveryLog.findOneAndUpdate(
    { deliveryId: payload.deliveryId },
    { $set: { jobId, queueMode: "in-memory", maxAttempts } }
  ).catch(() => {});

  const taskPromise = runInProcessWithRetries(jobId, payload, maxAttempts, retryBaseMs);
  if (options.awaitCompletion) {
    const outcome = await taskPromise;
    return { jobId, queueMode: "in-memory", ok: outcome.ok };
  }

  const tracked = taskPromise.then(() => undefined);
  pendingFallbackTasks.add(tracked);
  void tracked.finally(() => pendingFallbackTasks.delete(tracked));
  return { jobId, queueMode: "in-memory" };
}

export async function flushInProcessNotificationQueue(): Promise<void> {
  if (pendingFallbackTasks.size > 0) {
    await Promise.allSettled(Array.from(pendingFallbackTasks));
  }
}

export async function listFailedJobs(statusFilter?: string) {
  const query: Record<string, unknown> = {};
  if (statusFilter && statusFilter !== "all") {
    query.status = statusFilter;
  }
  return NotificationDeadLetter.find(query).sort({ failedAt: -1 }).limit(100).lean();
}

export async function retryFailedJob(
  dlqId: string,
  actor: string,
  options: EnqueueJobOptions = { awaitCompletion: true }
) {
  const entry = await NotificationDeadLetter.findOne({ dlqId });
  if (!entry) return null;

  entry.status = "retrying";
  entry.resolvedBy = actor;
  await entry.save();

  const payload = entry.payload as unknown as NotificationJobPayload;
  await NotificationDeliveryLog.findOneAndUpdate(
    { deliveryId: payload.deliveryId },
    { $set: { status: "queued", lastError: "" } }
  ).catch(() => {});

  const result = await enqueueNotificationJob(payload, {
    maxAttempts: options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    retryBaseMs: options.retryBaseMs ?? DEFAULT_RETRY_BASE_MS,
    awaitCompletion: options.awaitCompletion ?? true,
  });

  if (result.ok !== false) {
    entry.status = "replayed";
    entry.replayedAt = new Date();
    entry.resolvedBy = actor;
    await entry.save();
  } else {
    entry.status = "failed";
    await entry.save();
  }

  return { entry: entry.toObject(), replay: result };
}

export async function retryAllFailedJobs(actor: string) {
  const pending = await NotificationDeadLetter.find({ status: "failed" }).lean();
  let replayed = 0;
  let failedAgain = 0;
  for (const job of pending) {
    const outcome = await retryFailedJob(job.dlqId, actor, { awaitCompletion: true });
    if (outcome?.entry.status === "replayed") replayed += 1;
    else failedAgain += 1;
  }
  return { total: pending.length, replayed, failedAgain };
}

export async function discardFailedJob(dlqId: string, actor: string) {
  const updated = await NotificationDeadLetter.findOneAndUpdate(
    { dlqId },
    { $set: { status: "discarded", discardedAt: new Date(), resolvedBy: actor } },
    { returnDocument: "after" }
  ).lean();
  return updated;
}

export async function getQueueStats() {
  const [dlqFailed, dlqReplayed, dlqDiscarded, deliveryCounts] = await Promise.all([
    NotificationDeadLetter.countDocuments({ status: "failed" }),
    NotificationDeadLetter.countDocuments({ status: "replayed" }),
    NotificationDeadLetter.countDocuments({ status: "discarded" }),
    NotificationDeliveryLog.aggregate<{ _id: string; count: number }>([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
  ]);

  const byStatus: Record<string, number> = {
    queued: 0,
    sent: 0,
    delivered: 0,
    opened: 0,
    failed: 0,
    suppressed: 0,
  };
  for (const row of deliveryCounts) {
    byStatus[row._id] = row.count;
  }

  let bullCounts: Record<string, number> | null = null;
  if (queueMode === "bullmq" && bullQueue) {
    try {
      bullCounts = await bullQueue.getJobCounts("waiting", "active", "completed", "failed", "delayed");
    } catch {
      bullCounts = null;
    }
  }

  return {
    queueName: QUEUE_NAME,
    mode: queueMode,
    redisConfigured: Boolean((process.env.REDIS_URL || "").trim()),
    maxAttempts: DEFAULT_MAX_ATTEMPTS,
    retryBaseMs: DEFAULT_RETRY_BASE_MS,
    workers: {
      active: bullCounts?.active ?? inProcessActive,
      waiting: bullCounts?.waiting ?? pendingFallbackTasks.size,
      completed: bullCounts?.completed ?? inProcessCompleted,
      failed: bullCounts?.failed ?? inProcessFailed,
    },
    deadLetterQueue: {
      failed: dlqFailed,
      replayed: dlqReplayed,
      discarded: dlqDiscarded,
    },
    deliveries: byStatus,
    providers: getProviderReadiness(),
  };
}

export async function closeNotificationQueue(): Promise<void> {
  await flushInProcessNotificationQueue();
  if (bullWorker) {
    await bullWorker.close().catch(() => {});
    bullWorker = null;
  }
  if (bullQueue) {
    await bullQueue.close().catch(() => {});
    bullQueue = null;
  }
  if (redisConnection) {
    await redisConnection.quit().catch(() => {});
    redisConnection = null;
  }
  queueMode = "in-memory";
}
