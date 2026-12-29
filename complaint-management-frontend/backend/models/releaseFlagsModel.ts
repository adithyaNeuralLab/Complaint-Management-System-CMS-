import mongoose, { type Model } from "mongoose";

export interface IFeatureFlag {
  key: string;
  name: string;
  description: string;
  enabled: boolean;
  rolloutPercent: number;
  allowedRoles: string[];
  allowedTenants: string[];
  updatedBy: string;
  updatedAtIso: string;
}

const featureFlagSchema = new mongoose.Schema<IFeatureFlag>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    enabled: { type: Boolean, default: true },
    rolloutPercent: { type: Number, default: 100, min: 0, max: 100 },
    allowedRoles: { type: [String], default: [] },
    allowedTenants: { type: [String], default: [] },
    updatedBy: { type: String, default: "System" },
    updatedAtIso: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: true }
);

export const FeatureFlag: Model<IFeatureFlag> =
  (mongoose.models.FeatureFlag as Model<IFeatureFlag> | undefined) ||
  mongoose.model<IFeatureFlag>("FeatureFlag", featureFlagSchema);
