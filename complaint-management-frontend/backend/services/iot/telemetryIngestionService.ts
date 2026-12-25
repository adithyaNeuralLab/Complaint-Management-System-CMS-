import crypto from "crypto";
import {
  AuditLog,
  CampusAsset,
  Complaint,
  IotDevice,
  SensorAlertRule,
  SensorTelemetryBucket,
  type IIotDevice,
  type ISensorAlertRule,
} from "../../models";
import { generateNextComplaintId, nowIso, todayDate } from "../complaintHelpers";
import { broadcastEvent } from "../../utils/notifications";
import { AuthError, NotFoundError } from "../../utils/errors";
import { hashIotApiKey } from "./iotSeed";

export function generateDeviceApiKey(): { rawKey: string; hash: string; prefix: string } {
  const rawKey = `cms-iot-${crypto.randomBytes(18).toString("hex")}`;
  return {
    rawKey,
    hash: hashIotApiKey(rawKey),
    prefix: rawKey.slice(0, 12),
  };
}

export async function authenticateIotDevice(deviceId: string, rawApiKey: string) {
  const device = await IotDevice.findOne({ deviceId });
  if (!device) throw new NotFoundError(`IoT device '${deviceId}' not found`);

  const incomingHash = hashIotApiKey(rawApiKey);
  const a = Buffer.from(incomingHash, "hex");
  const b = Buffer.from(device.apiKeyHash, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AuthError("Invalid IoT device API key");
  }
  return device;
}

function evaluateRuleCondition(
  rule: ISensorAlertRule,
  value: number,
  historicalValues: number[]
): { triggered: boolean; reason: string } {
  if (rule.operator === "gt") {
    return { triggered: value > rule.threshold, reason: `${value} > ${rule.threshold}` };
  }
  if (rule.operator === "gte") {
    return { triggered: value >= rule.threshold, reason: `${value} >= ${rule.threshold}` };
  }
  if (rule.operator === "lt") {
    return { triggered: value < rule.threshold, reason: `${value} < ${rule.threshold}` };
  }
  if (rule.operator === "lte") {
    return { triggered: value <= rule.threshold, reason: `${value} <= ${rule.threshold}` };
  }
  if (rule.operator === "eq") {
    return { triggered: value === rule.threshold, reason: `${value} == ${rule.threshold}` };
  }

  // Z-score anomaly detection against recent historical samples (falls back to threshold if < 4 samples)
  if (historicalValues.length >= 4) {
    const mean = historicalValues.reduce((s, n) => s + n, 0) / historicalValues.length;
    const variance =
      historicalValues.reduce((s, n) => s + (n - mean) * (n - mean), 0) / historicalValues.length;
    const std = Math.sqrt(variance);
    const zLimit = rule.zScoreThreshold ?? 2.5;
    if (std > 0.0001) {
      const z = Math.abs((value - mean) / std);
      return {
        triggered: z >= zLimit,
        reason: `Z-score ${z.toFixed(2)} >= ${zLimit} (mean=${mean.toFixed(1)}, std=${std.toFixed(1)})`,
      };
    }
  }
  return {
    triggered: value > rule.threshold,
    reason: `Fallback anomaly check ${value} > ${rule.threshold}`,
  };
}

export interface TelemetryIngestResult {
  deviceId: string;
  sensorType: IIotDevice["sensorType"];
  value: number;
  unit: string;
  timestamp: string;
  bucketDate: string;
  triggeredRules: Array<{
    ruleId: string;
    ruleName: string;
    reason: string;
    action: "created_ticket" | "deduplicated_existing_ticket" | "alert_only";
    complaintId?: string;
  }>;
}

export async function ingestSensorReading(params: {
  deviceId: string;
  value: number;
  timestamp?: string;
  meta?: Record<string, unknown>;
}): Promise<TelemetryIngestResult> {
  const device = await IotDevice.findOne({ deviceId: params.deviceId });
  if (!device) throw new NotFoundError(`IoT device '${params.deviceId}' not found`);

  const ts = params.timestamp || nowIso();
  const bucketDate = ts.slice(0, 10);

  // 1. Fetch recent values for anomaly Z-score before appending current sample
  const recentBuckets = await SensorTelemetryBucket.find({ deviceId: device.deviceId })
    .sort({ bucketDate: -1 })
    .limit(3)
    .lean();
  const historicalValues = recentBuckets
    .flatMap((b) => (b.samples || []).map((s) => s.value))
    .slice(-50);

  // 2. Store reading efficiently in daily time-series bucket
  const existingBucket = await SensorTelemetryBucket.findOne({
    deviceId: device.deviceId,
    bucketDate,
  });
  if (!existingBucket) {
    await SensorTelemetryBucket.create({
      deviceId: device.deviceId,
      sensorType: device.sensorType,
      bucketDate,
      sampleCount: 1,
      minValue: params.value,
      maxValue: params.value,
      sumValue: params.value,
      samples: [{ ts, value: params.value, meta: params.meta }],
    });
  } else {
    existingBucket.sampleCount += 1;
    existingBucket.minValue = Math.min(existingBucket.minValue, params.value);
    existingBucket.maxValue = Math.max(existingBucket.maxValue, params.value);
    existingBucket.sumValue += params.value;
    existingBucket.samples.push({ ts, value: params.value, meta: params.meta });
    if (existingBucket.samples.length > 500) {
      existingBucket.samples = existingBucket.samples.slice(-500);
    }
    await existingBucket.save();
  }

  // 3. Evaluate threshold & anomaly rules
  const rules = await SensorAlertRule.find({
    enabled: true,
    sensorType: device.sensorType,
    $or: [{ deviceId: "" }, { deviceId: null }, { deviceId: device.deviceId }],
  });

  const triggeredRules: TelemetryIngestResult["triggeredRules"] = [];
  let anyTriggered = false;

  for (const rule of rules) {
    const evalRes = evaluateRuleCondition(rule.toObject(), params.value, historicalValues);
    if (!evalRes.triggered) continue;
    anyTriggered = true;

    let action: "created_ticket" | "deduplicated_existing_ticket" | "alert_only" = "alert_only";
    let complaintId: string | undefined;

    if (rule.autoCreateTicket) {
      // Deduplicate against existing open ticket linked to this asset/device
      const locationStr = `${device.building} · ${device.roomCode || device.campusZone}`;
      const existingOpen = await Complaint.findOne({
        status: { $ne: "Resolved" },
        is_archived: { $ne: true },
        $or: [
          ...(device.assetCode ? [{ asset_id: device.assetCode }] : []),
          { location: locationStr, category: rule.complaintCategory },
        ],
      });

      if (existingOpen) {
        action = "deduplicated_existing_ticket";
        complaintId = existingOpen.complaint_id;
        existingOpen.history.push({
          action: "IoT Telemetry Alert (Deduplicated)",
          status: existingOpen.status,
          note: `Sensor ${device.deviceId} (${device.name}) reported ${params.value}${device.unit} [${rule.name}: ${evalRes.reason}].`,
          actor: "IoT Ingestion Engine",
          timestamp: ts,
        });
        await existingOpen.save();
      } else {
        action = "created_ticket";
        complaintId = await generateNextComplaintId();
        const slaHours = rule.severity === "High" ? 24 : rule.severity === "Low" ? 120 : 72;

        await Complaint.create({
          complaint_id: complaintId,
          tracking_token: `IOT-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
          reporter_user_id: "iot-system",
          reporter_role: "System",
          student_name: `IoT Sensor (${device.deviceId})`,
          student_email: "iot-alerts@campus.edu",
          category: rule.complaintCategory,
          department:
            rule.complaintCategory === "IT & Wi-Fi"
              ? "IT & Network Services"
              : rule.complaintCategory === "Hostel"
                ? "Hostel & Residential"
                : "Facility Operations",
          campus_zone: device.campusZone,
          location: locationStr,
          asset_id: device.assetCode || device.deviceId,
          description: `[Auto-IoT Alert] ${rule.name} triggered on ${device.name} (${device.deviceId}): reading ${params.value} ${device.unit} (${evalRes.reason}).`,
          priority: rule.severity,
          priority_score: rule.severity === "High" ? 85 : 45,
          status: "Pending",
          assigned_to: "Facility Engineering Desk",
          date_submitted: todayDate(),
          sla_hours: slaHours,
          sla_due_at: new Date(Date.now() + slaHours * 3_600_000).toISOString(),
          history: [
            {
              action: "Auto-Created from IoT Sensor Rule",
              status: "Pending",
              note: `Rule ${rule.ruleId} (${evalRes.reason}) linked to asset ${device.assetCode || device.deviceId}.`,
              actor: "IoT Ingestion Engine",
              timestamp: ts,
            },
          ],
        });

        if (device.assetCode) {
          await CampusAsset.updateOne(
            { assetCode: device.assetCode },
            { $set: { status: "Needs Service" } }
          );
        }

        await AuditLog.create({
          actorId: device.deviceId,
          actorEmail: "iot-alerts@campus.edu",
          actorRole: "System",
          action: "IOT_AUTO_TICKET_CREATED",
          targetType: "Complaint",
          targetId: complaintId,
          details: `Device ${device.deviceId} triggered ${rule.ruleId} (${evalRes.reason}) -> ${complaintId}`,
        });
      }
    }

    rule.lastTriggeredAt = ts;
    await rule.save();
    triggeredRules.push({
      ruleId: rule.ruleId,
      ruleName: rule.name,
      reason: evalRes.reason,
      action,
      complaintId,
    });
  }

  device.lastValue = params.value;
  device.lastReadingAt = ts;
  device.status = anyTriggered ? "Alert" : "Online";
  await device.save();

  broadcastEvent("iot:reading", {
    deviceId: device.deviceId,
    name: device.name,
    sensorType: device.sensorType,
    value: params.value,
    unit: device.unit,
    status: device.status,
    campusZone: device.campusZone,
    roomCode: device.roomCode,
    triggeredCount: triggeredRules.length,
  });

  return {
    deviceId: device.deviceId,
    sensorType: device.sensorType,
    value: params.value,
    unit: device.unit,
    timestamp: ts,
    bucketDate,
    triggeredRules,
  };
}

export async function ingestMqttBridgeMessage(params: {
  topic: string;
  value: number;
  timestamp?: string;
  meta?: Record<string, unknown>;
}): Promise<TelemetryIngestResult> {
  // Expected MQTT topic: campus/sensors/<deviceId>/<sensorType>
  const parts = String(params.topic || "").split("/").filter(Boolean);
  const deviceIdFromTopic = parts.length >= 3 ? parts[2] : "";
  const device =
    (await IotDevice.findOne({ mqttTopic: params.topic }).lean()) ||
    (deviceIdFromTopic ? await IotDevice.findOne({ deviceId: deviceIdFromTopic }).lean() : null);

  if (!device) {
    throw new NotFoundError(`No IoT device mapped to MQTT topic '${params.topic}'`);
  }

  return ingestSensorReading({
    deviceId: device.deviceId,
    value: params.value,
    timestamp: params.timestamp,
    meta: { ...params.meta, mqttTopic: params.topic },
  });
}
