const mongoose = require("mongoose");
const models = require("../models");
const { ensureSeedData, DEFAULT_SYSTEM_CONFIG } = require("../seedData");
const { logger } = require("../utils/logger");
const { ServiceUnavailableError } = require("../utils/errors");

const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/complaint_management";

let dbError = null;
mongoose.set("bufferCommands", false);

function connectDatabase(onReady) {
  mongoose
    .connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
    .then(async () => {
      dbError = null;
      logger.info("MongoDB connected successfully");
      await ensureSeedData(models);
      if (typeof onReady === "function") {
        await onReady();
      }
    })
    .catch((error) => {
      dbError = error.message;
      logger.error({ err: error }, "MongoDB connection error");
    });

  mongoose.connection.on("connected", () => {
    dbError = null;
  });

  mongoose.connection.on("disconnected", () => {
    logger.warn("MongoDB connection disconnected");
  });
}

async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close(false);
    logger.info("MongoDB connection closed cleanly");
  }
}

function getDbStatus() {
  return {
    connected: mongoose.connection.readyState === 1,
    readyState: mongoose.connection.readyState,
    error: dbError,
  };
}

function requireDatabase(_req, _res, next) {
  if (mongoose.connection.readyState !== 1) {
    return next(
      new ServiceUnavailableError("Database unavailable. Ensure MongoDB is running.", [
        { field: "database", message: dbError || "MongoDB not connected" },
      ])
    );
  }
  return next();
}

async function getSystemConfig() {
  const cfg = await models.SystemConfig.findOne({ key: "default" }).lean();
  return cfg || DEFAULT_SYSTEM_CONFIG;
}

module.exports = {
  MONGODB_URI,
  connectDatabase,
  disconnectDatabase,
  getDbStatus,
  requireDatabase,
  getSystemConfig,
};
