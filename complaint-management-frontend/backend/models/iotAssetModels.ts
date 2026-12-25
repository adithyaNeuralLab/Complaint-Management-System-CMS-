import mongoose, { type HydratedDocument, type Model } from "mongoose";

export type SensorType =
  | "water_level"
  | "water_leak"
  | "power"
  | "temperature"
  | "air_quality"
  | "wifi_ap"
  | "cctv_door";

export interface IIotDevice {
  deviceId: string;
  name: string;
  sensorType: SensorType;
  unit: string;
  campusZone: string;
  building: string;
  roomCode: string;
  assetCode: string;
  apiKeyHash: string;
  apiKeyPrefix: string;
  mqttTopic: string;
  status: "Online" | "Alert" | "Offline";
  lastValue: number | null;
  lastReadingAt?: string | null;
  mapCoords: { x: number; y: number };
}

export interface ISensorSample {
  ts: string;
  value: number;
  meta?: Record<string, unknown>;
}

/**
 * Time-series bucket pattern: stores up to 1 day of samples per device per document,
 * keeping rollups (min, max, sum, sampleCount) pre-aggregated for fast anomaly & chart queries.
 */
export interface ISensorTelemetryBucket {
  deviceId: string;
  sensorType: SensorType;
  bucketDate: string; // YYYY-MM-DD
  sampleCount: number;
  minValue: number;
  maxValue: number;
  sumValue: number;
  samples: ISensorSample[];
}

export interface ISensorAlertRule {
  ruleId: string;
  name: string;
  sensorType: SensorType;
  deviceId?: string; // empty = applies to all devices of sensorType
  operator: "gt" | "lt" | "gte" | "lte" | "eq" | "zscore";
  threshold: number;
  zScoreThreshold?: number;
  severity: "High" | "Medium" | "Low";
  complaintCategory: string;
  cooldownMinutes: number;
  enabled: boolean;
  autoCreateTicket: boolean;
  lastTriggeredAt?: string | null;
}

export interface IPreventiveWorkOrder {
  workOrderId: string;
  assetCode: string;
  assetName: string;
  triggerType: "service_interval" | "warranty_expiry" | "manual";
  title: string;
  dueDate: string;
  status: "Scheduled" | "In Progress" | "Completed" | "Overdue";
  assignedTechnician: string;
  assignedEmail: string;
  checklistTemplateName: string;
  checklist: Array<{ item: string; done: boolean; note?: string }>;
  completionProof?: {
    photoUrl: string;
    signatureHash: string;
    signedBy: string;
    completedAt: string;
  } | null;
  partsUsed: Array<{
    sku: string;
    name: string;
    quantity: number;
    unitCost: number;
    totalCost: number;
  }>;
  totalPartsCost: number;
}

export interface ISparePart {
  sku: string;
  name: string;
  category: string;
  unitCost: number;
  stockQty: number;
  reorderLevel: number;
  locationBin: string;
  supplierName: string;
  usageLog: Array<{
    ticketOrWorkOrderId: string;
    quantity: number;
    totalCost: number;
    usedBy: string;
    usedAt: string;
  }>;
}

export interface IFloorPlanRoom {
  roomCode: string;
  label: string;
  category: string;
  x: number;
  y: number;
  w: number;
  h: number;
  qrPayload: string;
}

export interface IFloorPlan {
  planId: string;
  building: string;
  floorLabel: string;
  campusZone: string;
  format: "svg" | "geojson";
  svgContent?: string;
  geoJson?: Record<string, unknown> | null;
  rooms: IFloorPlanRoom[];
  uploadedBy: string;
}

export type IotDeviceDocument = HydratedDocument<IIotDevice>;
export type SensorTelemetryBucketDocument = HydratedDocument<ISensorTelemetryBucket>;
export type SensorAlertRuleDocument = HydratedDocument<ISensorAlertRule>;
export type PreventiveWorkOrderDocument = HydratedDocument<IPreventiveWorkOrder>;
export type SparePartDocument = HydratedDocument<ISparePart>;
export type FloorPlanDocument = HydratedDocument<IFloorPlan>;

const iotDeviceSchema = new mongoose.Schema<IIotDevice>(
  {
    deviceId: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    sensorType: {
      type: String,
      enum: ["water_level", "water_leak", "power", "temperature", "air_quality", "wifi_ap", "cctv_door"],
      required: true,
      index: true,
    },
    unit: { type: String, default: "" },
    campusZone: { type: String, default: "Academic Block A" },
    building: { type: String, default: "Academic Block A" },
    roomCode: { type: String, default: "" },
    assetCode: { type: String, default: "", index: true },
    apiKeyHash: { type: String, required: true, index: true },
    apiKeyPrefix: { type: String, default: "" },
    mqttTopic: { type: String, default: "" },
    status: { type: String, enum: ["Online", "Alert", "Offline"], default: "Online" },
    lastValue: { type: Number, default: null },
    lastReadingAt: { type: String, default: null },
    mapCoords: {
      x: { type: Number, default: 120 },
      y: { type: Number, default: 120 },
    },
  },
  { timestamps: true }
);

const sensorTelemetryBucketSchema = new mongoose.Schema<ISensorTelemetryBucket>(
  {
    deviceId: { type: String, required: true, index: true },
    sensorType: {
      type: String,
      enum: ["water_level", "water_leak", "power", "temperature", "air_quality", "wifi_ap", "cctv_door"],
      required: true,
    },
    bucketDate: { type: String, required: true },
    sampleCount: { type: Number, default: 0 },
    minValue: { type: Number, default: 0 },
    maxValue: { type: Number, default: 0 },
    sumValue: { type: Number, default: 0 },
    samples: {
      type: [
        {
          ts: { type: String, required: true },
          value: { type: Number, required: true },
          meta: { type: mongoose.Schema.Types.Mixed, default: undefined },
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

sensorTelemetryBucketSchema.index({ deviceId: 1, bucketDate: -1 }, { unique: true });
sensorTelemetryBucketSchema.index({ sensorType: 1, bucketDate: -1 });

const sensorAlertRuleSchema = new mongoose.Schema<ISensorAlertRule>(
  {
    ruleId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    sensorType: {
      type: String,
      enum: ["water_level", "water_leak", "power", "temperature", "air_quality", "wifi_ap", "cctv_door"],
      required: true,
      index: true,
    },
    deviceId: { type: String, default: "" },
    operator: {
      type: String,
      enum: ["gt", "lt", "gte", "lte", "eq", "zscore"],
      required: true,
    },
    threshold: { type: Number, required: true },
    zScoreThreshold: { type: Number, default: 2.5 },
    severity: { type: String, enum: ["High", "Medium", "Low"], default: "High" },
    complaintCategory: { type: String, default: "Hostel" },
    cooldownMinutes: { type: Number, default: 30 },
    enabled: { type: Boolean, default: true },
    autoCreateTicket: { type: Boolean, default: true },
    lastTriggeredAt: { type: String, default: null },
  },
  { timestamps: true }
);

const preventiveWorkOrderSchema = new mongoose.Schema<IPreventiveWorkOrder>(
  {
    workOrderId: { type: String, required: true, unique: true, index: true },
    assetCode: { type: String, required: true, index: true },
    assetName: { type: String, required: true },
    triggerType: {
      type: String,
      enum: ["service_interval", "warranty_expiry", "manual"],
      default: "service_interval",
    },
    title: { type: String, required: true },
    dueDate: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ["Scheduled", "In Progress", "Completed", "Overdue"],
      default: "Scheduled",
      index: true,
    },
    assignedTechnician: { type: String, default: "Facility Technician" },
    assignedEmail: { type: String, default: "coord@campus.edu" },
    checklistTemplateName: { type: String, default: "Standard Preventive Checklist" },
    checklist: {
      type: [{ item: String, done: { type: Boolean, default: false }, note: { type: String, default: "" } }],
      default: [],
    },
    completionProof: {
      type: {
        photoUrl: String,
        signatureHash: String,
        signedBy: String,
        completedAt: String,
      },
      default: null,
    },
    partsUsed: {
      type: [
        {
          sku: String,
          name: String,
          quantity: Number,
          unitCost: Number,
          totalCost: Number,
        },
      ],
      default: [],
    },
    totalPartsCost: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const sparePartSchema = new mongoose.Schema<ISparePart>(
  {
    sku: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, default: "Electrical" },
    unitCost: { type: Number, min: 0, required: true },
    stockQty: { type: Number, min: 0, required: true },
    reorderLevel: { type: Number, min: 0, default: 5 },
    locationBin: { type: String, default: "Central Store · A1" },
    supplierName: { type: String, default: "Campus Hardware Supply" },
    usageLog: {
      type: [
        {
          ticketOrWorkOrderId: String,
          quantity: Number,
          totalCost: Number,
          usedBy: String,
          usedAt: String,
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

const floorPlanSchema = new mongoose.Schema<IFloorPlan>(
  {
    planId: { type: String, required: true, unique: true, index: true },
    building: { type: String, required: true, trim: true },
    floorLabel: { type: String, required: true, trim: true },
    campusZone: { type: String, required: true, index: true },
    format: { type: String, enum: ["svg", "geojson"], default: "svg" },
    svgContent: { type: String, default: "" },
    geoJson: { type: mongoose.Schema.Types.Mixed, default: null },
    rooms: {
      type: [
        {
          roomCode: String,
          label: String,
          category: String,
          x: Number,
          y: Number,
          w: Number,
          h: Number,
          qrPayload: String,
        },
      ],
      default: [],
    },
    uploadedBy: { type: String, default: "System" },
  },
  { timestamps: true }
);

export const IotDevice: Model<IIotDevice> =
  (mongoose.models.IotDevice as Model<IIotDevice> | undefined) ||
  mongoose.model<IIotDevice>("IotDevice", iotDeviceSchema);

export const SensorTelemetryBucket: Model<ISensorTelemetryBucket> =
  (mongoose.models.SensorTelemetryBucket as Model<ISensorTelemetryBucket> | undefined) ||
  mongoose.model<ISensorTelemetryBucket>("SensorTelemetryBucket", sensorTelemetryBucketSchema);

export const SensorAlertRule: Model<ISensorAlertRule> =
  (mongoose.models.SensorAlertRule as Model<ISensorAlertRule> | undefined) ||
  mongoose.model<ISensorAlertRule>("SensorAlertRule", sensorAlertRuleSchema);

export const PreventiveWorkOrder: Model<IPreventiveWorkOrder> =
  (mongoose.models.PreventiveWorkOrder as Model<IPreventiveWorkOrder> | undefined) ||
  mongoose.model<IPreventiveWorkOrder>("PreventiveWorkOrder", preventiveWorkOrderSchema);

export const SparePart: Model<ISparePart> =
  (mongoose.models.SparePart as Model<ISparePart> | undefined) ||
  mongoose.model<ISparePart>("SparePart", sparePartSchema);

export const FloorPlan: Model<IFloorPlan> =
  (mongoose.models.FloorPlan as Model<IFloorPlan> | undefined) ||
  mongoose.model<IFloorPlan>("FloorPlan", floorPlanSchema);
