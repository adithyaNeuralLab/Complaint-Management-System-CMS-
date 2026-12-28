import mongoose, { type Model } from "mongoose";

// ===============================
// 1. MULTI-TENANT REGISTRY (BRANDING, DOMAINS, SLA & HOLIDAYS)
// ===============================

export interface ITenantBranding {
  logoUrl: string;
  primaryColor: string;
  accentColor: string;
  portalTitle: string;
  footerText: string;
}

export interface ITenantSlaConfig {
  slaHoursByPriority: {
    High: number;
    Medium: number;
    Low: number;
  };
  workingDays: number[];
  holidays: string[];
  allowExternalAi: boolean;
  retentionDays: number;
}

export interface ITenant {
  tenantId: string;
  name: string;
  domains: string[];
  status: "active" | "suspended";
  branding: ITenantBranding;
  config: ITenantSlaConfig;
  limits: {
    maxUsers: number;
    maxStorageGb: number;
  };
  adminEmail: string;
  createdBy: string;
  createdAtIso: string;
}

const tenantSchema = new mongoose.Schema<ITenant>(
  {
    tenantId: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    domains: { type: [String], default: [], index: true },
    status: { type: String, enum: ["active", "suspended"], default: "active" },
    branding: {
      logoUrl: { type: String, default: "/favicon.svg" },
      primaryColor: { type: String, default: "#1d4ed8" },
      accentColor: { type: String, default: "#0ea5e9" },
      portalTitle: { type: String, default: "Campus CMS" },
      footerText: { type: String, default: "Smart Campus Governance Platform" },
    },
    config: {
      slaHoursByPriority: {
        High: { type: Number, default: 24 },
        Medium: { type: Number, default: 72 },
        Low: { type: Number, default: 120 },
      },
      workingDays: { type: [Number], default: [1, 2, 3, 4, 5, 6] },
      holidays: { type: [String], default: [] },
      allowExternalAi: { type: Boolean, default: false },
      retentionDays: { type: Number, default: 365 },
    },
    limits: {
      maxUsers: { type: Number, default: 10_000 },
      maxStorageGb: { type: Number, default: 100 },
    },
    adminEmail: { type: String, default: "admin@campus.edu", lowercase: true, trim: true },
    createdBy: { type: String, default: "System" },
    createdAtIso: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: true }
);

// ===============================
// 2. OBJECT STORAGE METADATA & LIFECYCLE RULES
// ===============================

export type StorageProviderKind = "local" | "s3" | "minio" | "azure";
export type StorageTier = "standard" | "infrequent" | "archive" | "expired";

export interface IStorageObjectRecord {
  objectKey: string;
  tenantId: string;
  provider: StorageProviderKind;
  bucket: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  compressedBytes: number;
  thumbnailKey: string;
  sha256: string;
  virusScanStatus: "clean" | "infected" | "skipped";
  virusScanEngine: string;
  virusSignature: string;
  storageTier: StorageTier;
  prefix: string;
  uploadedBy: string;
  createdAtIso: string;
  lastTransitionAt: string | null;
}

const storageObjectRecordSchema = new mongoose.Schema<IStorageObjectRecord>(
  {
    objectKey: { type: String, required: true, unique: true, trim: true },
    tenantId: { type: String, default: "default", index: true },
    provider: { type: String, enum: ["local", "s3", "minio", "azure"], default: "local" },
    bucket: { type: String, default: "campus-cms-media" },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    compressedBytes: { type: Number, default: 0 },
    thumbnailKey: { type: String, default: "" },
    sha256: { type: String, required: true },
    virusScanStatus: { type: String, enum: ["clean", "infected", "skipped"], default: "clean" },
    virusScanEngine: { type: String, default: "clamav-sandbox" },
    virusSignature: { type: String, default: "" },
    storageTier: {
      type: String,
      enum: ["standard", "infrequent", "archive", "expired"],
      default: "standard",
      index: true,
    },
    prefix: { type: String, default: "evidence/", index: true },
    uploadedBy: { type: String, default: "system" },
    createdAtIso: { type: String, default: () => new Date().toISOString(), index: true },
    lastTransitionAt: { type: String, default: null },
  },
  { timestamps: true }
);
storageObjectRecordSchema.index({ tenantId: 1, prefix: 1, storageTier: 1 });

export interface IStorageLifecycleRule {
  ruleId: string;
  tenantId: string;
  name: string;
  prefix: string;
  transitionToInfrequentDays: number;
  archiveDays: number;
  expireAfterDays: number;
  enabled: boolean;
}

const storageLifecycleRuleSchema = new mongoose.Schema<IStorageLifecycleRule>(
  {
    ruleId: { type: String, required: true, unique: true },
    tenantId: { type: String, default: "default", index: true },
    name: { type: String, required: true },
    prefix: { type: String, default: "evidence/" },
    transitionToInfrequentDays: { type: Number, default: 30, min: 1 },
    archiveDays: { type: Number, default: 90, min: 1 },
    expireAfterDays: { type: Number, default: 365, min: 1 },
    enabled: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const Tenant: Model<ITenant> =
  (mongoose.models.Tenant as Model<ITenant> | undefined) ||
  mongoose.model<ITenant>("Tenant", tenantSchema);

export const StorageObjectRecord: Model<IStorageObjectRecord> =
  (mongoose.models.StorageObjectRecord as Model<IStorageObjectRecord> | undefined) ||
  mongoose.model<IStorageObjectRecord>("StorageObjectRecord", storageObjectRecordSchema);

export const StorageLifecycleRule: Model<IStorageLifecycleRule> =
  (mongoose.models.StorageLifecycleRule as Model<IStorageLifecycleRule> | undefined) ||
  mongoose.model<IStorageLifecycleRule>("StorageLifecycleRule", storageLifecycleRuleSchema);
