import mongoose from "mongoose";
import type { NextFunction, Request, Response } from "express";
import { models, type ISystemConfig } from "../models";
import { ensureSeedData, DEFAULT_SYSTEM_CONFIG } from "../seedData";
import { logger } from "../utils/logger";
import { ServiceUnavailableError } from "../utils/errors";

export const MONGODB_URI: string =
  process.env.MONGODB_URI || "mongodb://localhost:27017/complaint_management";

export interface DbStatus {
  connected: boolean;
  readyState: number;
  error: string | null;
}

let dbError: string | null = null;
let readyPromise: Promise<void> = Promise.resolve();
mongoose.set("bufferCommands", false);

export function connectDatabase(onReady?: () => void | Promise<void>): Promise<void> {
  readyPromise = mongoose
    .connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
    .then(async () => {
      dbError = null;
      logger.info("MongoDB connected successfully");
      await ensureSeedData(models);
      if (typeof onReady === "function") {
        await onReady();
      }
    })
    .catch((error: Error) => {
      dbError = error.message;
      logger.error({ err: error }, "MongoDB connection error");
    });

  mongoose.connection.on("connected", () => {
    dbError = null;
  });

  mongoose.connection.on("disconnected", () => {
    logger.warn("MongoDB connection disconnected");
  });

  return readyPromise;
}

export function waitForDatabaseReady(): Promise<void> {
  return readyPromise;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close(false);
    logger.info("MongoDB connection closed cleanly");
  }
}

export function getDbStatus(): DbStatus {
  return {
    connected: mongoose.connection.readyState === 1,
    readyState: mongoose.connection.readyState,
    error: dbError,
  };
}

export function requireDatabase(_req: Request, _res: Response, next: NextFunction): void {
  if (mongoose.connection.readyState !== 1) {
    return next(
      new ServiceUnavailableError("Database unavailable. Ensure MongoDB is running.", [
        { field: "database", message: dbError || "MongoDB not connected" },
      ])
    );
  }
  return next();
}

export async function getSystemConfig(): Promise<ISystemConfig> {
  const cfg = (await models.SystemConfig.findOne({ key: "default" }).lean()) as ISystemConfig | null;
  return cfg || DEFAULT_SYSTEM_CONFIG;
}
