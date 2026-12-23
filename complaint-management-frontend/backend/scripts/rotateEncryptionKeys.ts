import mongoose from "mongoose";
import { rotateEncryptedRecords } from "../services/security";
import { logger } from "../utils/logger";

const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/complaint_management";

async function runCli(): Promise<void> {
  const keyIdArg = process.argv.find((a) => a.startsWith("--key-id="));
  const keyMaterialArg = process.argv.find((a) => a.startsWith("--key-material="));
  const newKeyId = keyIdArg?.split("=")[1] || process.env.NEW_ENCRYPTION_KEY_ID || `k-${Date.now()}`;
  const newKeyMaterial = keyMaterialArg?.split("=")[1] || process.env.NEW_ENCRYPTION_KEY_MATERIAL;

  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    const summary = await rotateEncryptedRecords({ newKeyId, newKeyMaterial });
    logger.info({ summary }, "AES-256-GCM field-level encryption key rotation complete.");
  } catch (err) {
    logger.error({ err }, "Encryption key rotation failed");
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  void runCli();
}
