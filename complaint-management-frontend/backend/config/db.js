const mongoose = require("mongoose");
const models = require("../models");
const { ensureSeedData, DEFAULT_SYSTEM_CONFIG } = require("../seedData");

const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/complaint_management";

let dbError = null;
mongoose.set("bufferCommands", false);

function connectDatabase(onReady) {
  mongoose
    .connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
    .then(async () => {
      dbError = null;
      console.log("MongoDB connected successfully");
      await ensureSeedData(models);
      if (typeof onReady === "function") {
        await onReady();
      }
    })
    .catch((error) => {
      dbError = error.message;
      console.log("MongoDB connection error:", error.message);
    });

  mongoose.connection.on("connected", () => {
    dbError = null;
  });
}

function getDbStatus() {
  return {
    connected: mongoose.connection.readyState === 1,
    error: dbError,
  };
}

function requireDatabase(_req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      message: "Database unavailable. Ensure MongoDB is running.",
      error: dbError || "MongoDB not connected",
    });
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
  getDbStatus,
  requireDatabase,
  getSystemConfig,
};
