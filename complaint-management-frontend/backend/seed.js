const mongoose = require("mongoose");
const models = require("./models");
const { ensureSeedData } = require("./seedData");
const { logger } = require("./utils/logger");

const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/complaint_management";

async function seed() {
  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await ensureSeedData(models, { force: true });
    logger.info("Database seeded successfully with RBAC users, config, KB, and sample complaints.");
  } catch (err) {
    logger.error({ err }, "Seed failed");
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seed();
