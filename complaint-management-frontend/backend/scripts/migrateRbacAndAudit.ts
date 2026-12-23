import mongoose from "mongoose";
import { backfillAuditLogChain, ensureDefaultRolesMigrated } from "../services/security";
import { logger } from "../utils/logger";

const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/complaint_management";

export async function runRbacAndAuditMigration() {
  const rbac = await ensureDefaultRolesMigrated();
  const audit = await backfillAuditLogChain();
  return { rbac, audit };
}

async function runCli(): Promise<void> {
  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    const summary = await runRbacAndAuditMigration();
    logger.info({ summary }, "Migrated 7 built-in roles to RoleDefinition matrix and backfilled AuditLog hash chain.");
  } catch (err) {
    logger.error({ err }, "RBAC & Audit migration failed");
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  void runCli();
}
