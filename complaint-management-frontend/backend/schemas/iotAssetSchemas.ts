import { z } from "zod";

const sensorTypeEnum = z.enum([
  "water_level",
  "water_leak",
  "power",
  "temperature",
  "air_quality",
  "wifi_ap",
  "cctv_door",
]);

export const registerIotDeviceSchema = z.object({
  deviceId: z.string().trim().min(3).max(60),
  name: z.string().trim().min(3).max(120),
  sensorType: sensorTypeEnum,
  unit: z.string().trim().max(24).default(""),
  campusZone: z.string().trim().min(2).max(80),
  building: z.string().trim().min(2).max(80),
  roomCode: z.string().trim().max(40).default(""),
  assetCode: z.string().trim().max(60).default(""),
  mapCoords: z
    .object({
      x: z.coerce.number().min(0).max(1000).default(150),
      y: z.coerce.number().min(0).max(1000).default(150),
    })
    .optional(),
});

export const webhookIngestSchema = z.object({
  deviceId: z.string().trim().min(3).max(60),
  value: z.coerce.number().finite(),
  timestamp: z.string().datetime().optional(),
  meta: z.record(z.unknown()).optional(),
});

export const mqttBridgeIngestSchema = z.object({
  topic: z.string().trim().min(3).max(200),
  value: z.coerce.number().finite(),
  timestamp: z.string().datetime().optional(),
  meta: z.record(z.unknown()).optional(),
});

export const deviceIdParamsSchema = z.object({
  deviceId: z.string().trim().min(2).max(60),
});

export const createSensorRuleSchema = z.object({
  name: z.string().trim().min(3).max(140),
  sensorType: sensorTypeEnum,
  deviceId: z.string().trim().max(60).default(""),
  operator: z.enum(["gt", "lt", "gte", "lte", "eq", "zscore"]),
  threshold: z.coerce.number().finite(),
  zScoreThreshold: z.coerce.number().min(1).max(10).optional(),
  severity: z.enum(["High", "Medium", "Low"]).default("High"),
  complaintCategory: z.string().trim().min(2).max(60).default("Hostel"),
  cooldownMinutes: z.coerce.number().int().min(1).max(1440).default(30),
  enabled: z.boolean().default(true),
  autoCreateTicket: z.boolean().default(true),
});

export const updateSensorRuleSchema = z.object({
  name: z.string().trim().min(3).max(140).optional(),
  threshold: z.coerce.number().finite().optional(),
  enabled: z.boolean().optional(),
  autoCreateTicket: z.boolean().optional(),
  severity: z.enum(["High", "Medium", "Low"]).optional(),
});

export const completeWorkOrderSchema = z.object({
  photoUrl: z
    .string()
    .trim()
    .min(4)
    .max(400)
    .refine(
      (v) => v.startsWith("/uploads/") || v.startsWith("https://"),
      "Completion photo URL must start with /uploads/ or https://"
    ),
  signatureText: z.string().trim().min(2, "Technician signature is required").max(120),
  checklist: z
    .array(
      z.object({
        item: z.string().trim().min(1).max(200),
        done: z.boolean(),
        note: z.string().trim().max(200).optional(),
      })
    )
    .optional(),
  partsUsed: z
    .array(
      z.object({
        sku: z.string().trim().min(2).max(60),
        quantity: z.coerce.number().int().min(1).max(500),
      })
    )
    .optional(),
});

export const createSparePartSchema = z.object({
  sku: z.string().trim().min(2).max(60),
  name: z.string().trim().min(2).max(140),
  category: z.string().trim().max(60).default("General"),
  unitCost: z.coerce.number().min(0).max(10_000_000),
  stockQty: z.coerce.number().int().min(0).max(100_000),
  reorderLevel: z.coerce.number().int().min(0).max(10_000).default(5),
  locationBin: z.string().trim().max(80).default("Central Store"),
  supplierName: z.string().trim().max(120).default("Campus Hardware Supply"),
});

export const consumeSparePartSchema = z.object({
  quantity: z.coerce.number().int().min(1).max(500),
  ticketOrWorkOrderId: z.string().trim().min(2).max(64),
});

export const restockSparePartSchema = z.object({
  quantity: z.coerce.number().int().min(1).max(50_000),
});

export const skuParamsSchema = z.object({
  sku: z.string().trim().min(2).max(60),
});

export const idParamSchema = z.object({
  id: z.string().trim().min(2).max(64),
});

export const uploadFloorPlanSchema = z.object({
  building: z.string().trim().min(2).max(100),
  floorLabel: z.string().trim().min(1).max(40),
  campusZone: z.string().trim().min(2).max(80),
  format: z.enum(["svg", "geojson"]).default("svg"),
  svgContent: z.string().max(50_000).optional(),
  geoJson: z.record(z.unknown()).nullable().optional(),
  rooms: z
    .array(
      z.object({
        roomCode: z.string().trim().min(1).max(40),
        label: z.string().trim().min(1).max(120),
        category: z.string().trim().min(2).max(60).default("Classroom"),
        x: z.coerce.number().min(0).max(1000),
        y: z.coerce.number().min(0).max(1000),
        w: z.coerce.number().min(10).max(1000),
        h: z.coerce.number().min(10).max(1000),
      })
    )
    .min(1)
    .max(80),
});

export type RegisterIotDeviceDto = z.infer<typeof registerIotDeviceSchema>;
export type WebhookIngestDto = z.infer<typeof webhookIngestSchema>;
export type MqttBridgeIngestDto = z.infer<typeof mqttBridgeIngestSchema>;
export type CreateSensorRuleDto = z.infer<typeof createSensorRuleSchema>;
export type UpdateSensorRuleDto = z.infer<typeof updateSensorRuleSchema>;
export type CompleteWorkOrderDto = z.infer<typeof completeWorkOrderSchema>;
export type CreateSparePartDto = z.infer<typeof createSparePartSchema>;
export type ConsumeSparePartDto = z.infer<typeof consumeSparePartSchema>;
export type RestockSparePartDto = z.infer<typeof restockSparePartSchema>;
export type UploadFloorPlanDto = z.infer<typeof uploadFloorPlanSchema>;
