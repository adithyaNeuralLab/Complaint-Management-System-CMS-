import crypto from "crypto";
import express, { type Request, type Response } from "express";
import {
  FloorPlan,
  IotDevice,
  PreventiveWorkOrder,
  SensorAlertRule,
  SensorTelemetryBucket,
  SparePart,
} from "../models";
import { requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  completeWorkOrderSchema,
  consumeSparePartSchema,
  createSensorRuleSchema,
  createSparePartSchema,
  deviceIdParamsSchema,
  idParamSchema,
  mqttBridgeIngestSchema,
  registerIotDeviceSchema,
  restockSparePartSchema,
  skuParamsSchema,
  updateSensorRuleSchema,
  uploadFloorPlanSchema,
  webhookIngestSchema,
  type CompleteWorkOrderDto,
  type ConsumeSparePartDto,
  type CreateSensorRuleDto,
  type CreateSparePartDto,
  type MqttBridgeIngestDto,
  type RegisterIotDeviceDto,
  type RestockSparePartDto,
  type UpdateSensorRuleDto,
  type UploadFloorPlanDto,
  type WebhookIngestDto,
} from "../schemas/iotAssetSchemas";
import {
  authenticateIotDevice,
  completePreventiveWorkOrder,
  computeAssetLifecycleReport,
  consumeSparePart,
  generateDeviceApiKey,
  generateDuePreventiveWorkOrders,
  ingestMqttBridgeMessage,
  ingestSensorReading,
  PM_CHECKLIST_TEMPLATES,
} from "../services/iot";
import { AuthError, ConflictError, NotFoundError } from "../utils/errors";
import { requireAuth, requireRoles } from "../utils/security";

const router = express.Router();

const FACILITY_STAFF_ROLES = [
  "Department Coordinator",
  "Warden",
  "HOD",
  "Administrator",
  "Super Administrator",
];

function sanitizeSvgFloorPlan(rawSvg: string): string {
  return String(rawSvg || "")
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*["'][^"']*["']/gi, "")
    .replace(/javascript:/gi, "");
}

// ===============================
// 1. IOT DEVICES & TELEMETRY INGESTION (HTTPS WEBHOOK + MQTT BRIDGE)
// ===============================

router.get("/devices", requireDatabase, async (_req: Request, res: Response) => {
  const devices = await IotDevice.find({}, { apiKeyHash: 0 }).sort({ deviceId: 1 }).lean();
  res.json({ devices });
});

router.post(
  "/devices",
  requireDatabase,
  requireAuth,
  requireRoles(...FACILITY_STAFF_ROLES),
  validate({ body: registerIotDeviceSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as RegisterIotDeviceDto;
    const exists = await IotDevice.findOne({ deviceId: body.deviceId }).lean();
    if (exists) throw new ConflictError(`IoT device '${body.deviceId}' already exists`);

    const key = generateDeviceApiKey();
    const created = await IotDevice.create({
      ...body,
      apiKeyHash: key.hash,
      apiKeyPrefix: key.prefix,
      mqttTopic: `campus/sensors/${body.deviceId}/${body.sensorType}`,
      status: "Online",
      lastValue: null,
      mapCoords: body.mapCoords || { x: 150, y: 150 },
    });

    res.status(201).json({
      device: {
        deviceId: created.deviceId,
        name: created.name,
        sensorType: created.sensorType,
        mqttTopic: created.mqttTopic,
        campusZone: created.campusZone,
        roomCode: created.roomCode,
        assetCode: created.assetCode,
      },
      deviceApiKey: key.rawKey,
      warning: "Save this device API key now — only its SHA-256 hash is stored.",
    });
  }
);

router.post(
  "/ingest/webhook",
  requireDatabase,
  validate({ body: webhookIngestSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as WebhookIngestDto;
    const rawKey = String(req.headers["x-device-api-key"] || "").trim();
    if (!rawKey) throw new AuthError("X-Device-Api-Key header is required for IoT ingestion");

    await authenticateIotDevice(body.deviceId, rawKey);
    const result = await ingestSensorReading({
      deviceId: body.deviceId,
      value: body.value,
      timestamp: body.timestamp,
      meta: body.meta,
    });
    res.status(202).json(result);
  }
);

router.post(
  "/ingest/mqtt-bridge",
  requireDatabase,
  validate({ body: mqttBridgeIngestSchema }),
  async (req: Request, res: Response) => {
    const expectedSecret = process.env.MQTT_BRIDGE_SECRET || "cms-mqtt-bridge-dev";
    const provided = String(req.headers["x-mqtt-bridge-secret"] || "").trim();
    if (!provided || provided !== expectedSecret) {
      throw new AuthError("Invalid X-Mqtt-Bridge-Secret header");
    }

    const body = req.body as MqttBridgeIngestDto;
    const result = await ingestMqttBridgeMessage({
      topic: body.topic,
      value: body.value,
      timestamp: body.timestamp,
      meta: body.meta,
    });
    res.status(202).json(result);
  }
);

router.get(
  "/devices/:deviceId/telemetry",
  requireDatabase,
  validate({ params: deviceIdParamsSchema }),
  async (req: Request, res: Response) => {
    const { deviceId } = req.params as { deviceId: string };
    const buckets = await SensorTelemetryBucket.find({ deviceId })
      .sort({ bucketDate: -1 })
      .limit(14)
      .lean();
    res.json({ deviceId, buckets });
  }
);

// ===============================
// 2. THRESHOLD & ANOMALY RULES
// ===============================

router.get("/rules", requireDatabase, async (_req: Request, res: Response) => {
  const rules = await SensorAlertRule.find({}).sort({ ruleId: 1 }).lean();
  res.json({ rules });
});

router.post(
  "/rules",
  requireDatabase,
  requireAuth,
  requireRoles(...FACILITY_STAFF_ROLES),
  validate({ body: createSensorRuleSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateSensorRuleDto;
    const rule = await SensorAlertRule.create({
      ruleId: `IOT-RULE-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      ...body,
    });
    res.status(201).json({ rule });
  }
);

router.patch(
  "/rules/:id",
  requireDatabase,
  requireAuth,
  requireRoles(...FACILITY_STAFF_ROLES),
  validate({ params: idParamSchema, body: updateSensorRuleSchema }),
  async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const body = req.body as UpdateSensorRuleDto;
    const rule = await SensorAlertRule.findOneAndUpdate(
      { ruleId: id },
      { $set: body },
      { returnDocument: "after" }
    );
    if (!rule) throw new NotFoundError(`Sensor alert rule '${id}' not found`);
    res.json({ rule });
  }
);

router.delete(
  "/rules/:id",
  requireDatabase,
  requireAuth,
  requireRoles(...FACILITY_STAFF_ROLES),
  validate({ params: idParamSchema }),
  async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const del = await SensorAlertRule.deleteOne({ ruleId: id });
    if (del.deletedCount === 0) throw new NotFoundError(`Sensor alert rule '${id}' not found`);
    res.json({ deleted: true, ruleId: id });
  }
);

// ===============================
// 3. PREVENTIVE MAINTENANCE SCHEDULER & COMPLETION PROOF
// ===============================

router.get("/work-orders", requireDatabase, async (_req: Request, res: Response) => {
  const workOrders = await PreventiveWorkOrder.find({}).sort({ dueDate: 1 }).lean();
  res.json({ workOrders, checklistTemplates: PM_CHECKLIST_TEMPLATES });
});

router.post(
  "/work-orders/generate-due",
  requireDatabase,
  requireAuth,
  requireRoles(...FACILITY_STAFF_ROLES),
  async (_req: Request, res: Response) => {
    const summary = await generateDuePreventiveWorkOrders();
    res.status(201).json(summary);
  }
);

router.post(
  "/work-orders/:id/complete",
  requireDatabase,
  requireAuth,
  requireRoles(...FACILITY_STAFF_ROLES),
  validate({ params: idParamSchema, body: completeWorkOrderSchema }),
  async (req: Request, res: Response) => {
    const { id } = req.params as { id: string };
    const body = req.body as CompleteWorkOrderDto;
    const completed = await completePreventiveWorkOrder({
      workOrderId: id,
      photoUrl: body.photoUrl,
      signedBy: req.user!.name,
      signatureText: body.signatureText,
      checklist: body.checklist,
      partsUsed: body.partsUsed,
    });
    res.json({ workOrder: completed });
  }
);

// ===============================
// 4. SPARE-PARTS INVENTORY, REORDER ALERTS & COST PER TICKET
// ===============================

router.get("/spare-parts", requireDatabase, async (_req: Request, res: Response) => {
  const parts = await SparePart.find({}).sort({ sku: 1 }).lean();
  const lowStockAlerts = parts.filter((p) => p.stockQty <= p.reorderLevel);
  res.json({ parts, lowStockAlerts });
});

router.post(
  "/spare-parts",
  requireDatabase,
  requireAuth,
  requireRoles(...FACILITY_STAFF_ROLES),
  validate({ body: createSparePartSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateSparePartDto;
    const exists = await SparePart.findOne({ sku: body.sku }).lean();
    if (exists) throw new ConflictError(`Spare part SKU '${body.sku}' already exists`);
    const part = await SparePart.create({ ...body, usageLog: [] });
    res.status(201).json({ part });
  }
);

router.post(
  "/spare-parts/:sku/consume",
  requireDatabase,
  requireAuth,
  requireRoles(...FACILITY_STAFF_ROLES),
  validate({ params: skuParamsSchema, body: consumeSparePartSchema }),
  async (req: Request, res: Response) => {
    const { sku } = req.params as { sku: string };
    const body = req.body as ConsumeSparePartDto;
    const result = await consumeSparePart({
      sku,
      quantity: body.quantity,
      ticketOrWorkOrderId: body.ticketOrWorkOrderId,
      usedBy: req.user!.name,
    });
    res.json(result);
  }
);

router.post(
  "/spare-parts/:sku/restock",
  requireDatabase,
  requireAuth,
  requireRoles(...FACILITY_STAFF_ROLES),
  validate({ params: skuParamsSchema, body: restockSparePartSchema }),
  async (req: Request, res: Response) => {
    const { sku } = req.params as { sku: string };
    const body = req.body as RestockSparePartDto;
    const part = await SparePart.findOneAndUpdate(
      { sku },
      { $inc: { stockQty: body.quantity } },
      { returnDocument: "after" }
    );
    if (!part) throw new NotFoundError(`Spare part SKU '${sku}' not found`);
    res.json({ part });
  }
);

// ===============================
// 5. INDOOR FLOOR PLANS (SVG / GEOJSON)
// ===============================

router.get("/floor-plans", requireDatabase, async (_req: Request, res: Response) => {
  const floorPlans = await FloorPlan.find({}).sort({ building: 1, floorLabel: 1 }).lean();
  res.json({ floorPlans });
});

router.post(
  "/floor-plans",
  requireDatabase,
  requireAuth,
  requireRoles(...FACILITY_STAFF_ROLES),
  validate({ body: uploadFloorPlanSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as UploadFloorPlanDto;
    const planId = `FP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const roomsWithQr = body.rooms.map((r) => ({
      ...r,
      qrPayload: `?location=${encodeURIComponent(`${body.building} · ${r.roomCode}`)}&category=${encodeURIComponent(r.category)}&zone=${encodeURIComponent(body.campusZone)}`,
    }));

    const floorPlan = await FloorPlan.create({
      planId,
      building: body.building,
      floorLabel: body.floorLabel,
      campusZone: body.campusZone,
      format: body.format,
      svgContent: body.svgContent ? sanitizeSvgFloorPlan(body.svgContent) : "",
      geoJson: body.geoJson || null,
      rooms: roomsWithQr,
      uploadedBy: req.user!.name,
    });
    res.status(201).json({ floorPlan });
  }
);

// ===============================
// 6. ASSET LIFECYCLE (DEPRECIATION, TCO & REPLACE VS REPAIR)
// ===============================

router.get("/assets/lifecycle", requireDatabase, async (_req: Request, res: Response) => {
  const report = await computeAssetLifecycleReport();
  res.json(report);
});

export default router;
