import mongoose from "mongoose";
import { Complaint, KnowledgeArticle, Tenant, User } from "../models";
import { getIndexExplainPlans } from "../services/scale";
import { logger } from "../utils/logger";

const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/complaint_management";

async function run(): Promise<void> {
  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([
      Complaint.syncIndexes(),
      User.syncIndexes(),
      KnowledgeArticle.syncIndexes(),
      Tenant.syncIndexes(),
    ]);
    const report = await getIndexExplainPlans("default");
    logger.info({ report }, "Synchronized MongoDB compound & text indexes and captured explain() plans");
  } catch (err) {
    logger.error({ err }, "Index synchronization failed");
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  void run();
}
