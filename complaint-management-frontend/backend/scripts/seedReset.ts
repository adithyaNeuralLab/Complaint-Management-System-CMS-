import mongoose from "mongoose";
import { models } from "../models";
import { ensureSeedData } from "../seedData";
import { logger } from "../utils/logger";

const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/complaint_management";

/**
 * Clears all Campus CMS collections and re-seeds deterministic default data
 * (7 RBAC users, SystemConfig, KB articles, complaints, appointments, assets,
 * budgets, polls, notifications, and audit log).
 *
 * Can be called programmatically inside tests (reusing an active mongoose connection)
 * or executed directly as a CLI (`npm run seed:reset`).
 */
export async function resetAndSeedDatabase(): Promise<void> {
  await Promise.all([
    models.User.deleteMany({}),
    models.Complaint.deleteMany({}),
    models.KnowledgeArticle.deleteMany({}),
    models.NotificationLog.deleteMany({}),
    models.AuditLog.deleteMany({}),
    models.SystemConfig.deleteMany({}),
    models.Appointment.deleteMany({}),
    models.CampusAsset.deleteMany({}),
    models.BudgetEntry.deleteMany({}),
    models.PollSuggestion.deleteMany({}),
    models.VectorDocument.deleteMany({}),
    models.IncidentCluster.deleteMany({}),
    models.TriageRule.deleteMany({}),
    models.NotificationTemplate.deleteMany({}),
    models.NotificationDeliveryLog.deleteMany({}),
    models.NotificationDeadLetter.deleteMany({}),
    models.CannedResponse.deleteMany({}),
    models.SavedAnalyticsReport.deleteMany({}),
    models.RoleDefinition.deleteMany({}),
    models.ConsentRecord.deleteMany({}),
    models.ErasureRequest.deleteMany({}),
    models.HostelRoom.deleteMany({}),
    models.HostelRoomChangeRequest.deleteMany({}),
    models.HostelVisitorLog.deleteMany({}),
    models.HostelLeavePass.deleteMany({}),
    models.MessMenuItem.deleteMany({}),
    models.MessMealRating.deleteMany({}),
    models.MessHygieneInspection.deleteMany({}),
    models.BusRoute.deleteMany({}),
    models.LostFoundItem.deleteMany({}),
    models.StatutoryCase.deleteMany({}),
    models.IotDevice.deleteMany({}),
    models.SensorTelemetryBucket.deleteMany({}),
    models.SensorAlertRule.deleteMany({}),
    models.PreventiveWorkOrder.deleteMany({}),
    models.SparePart.deleteMany({}),
    models.FloorPlan.deleteMany({}),
    models.ChatChannelLink.deleteMany({}),
    models.CalendarConnection.deleteMany({}),
    models.ErpConnector.deleteMany({}),
    models.ErpSyncRun.deleteMany({}),
    models.CourseEnrollment.deleteMany({}),
    models.OutboundWebhook.deleteMany({}),
    models.WebhookDeliveryLog.deleteMany({}),
    models.DeveloperApiKey.deleteMany({}),
    models.ApiKeyUsageLog.deleteMany({}),
    models.InboundEmailMessage.deleteMany({}),
    models.MobileDeviceToken.deleteMany({}),
    models.SosLiveLocationSession.deleteMany({}),
    models.Tenant.deleteMany({}),
    models.StorageObjectRecord.deleteMany({}),
    models.StorageLifecycleRule.deleteMany({}),
    models.FeatureFlag.deleteMany({}),
  ]);

  await ensureSeedData(models, { force: true });
}

async function runCli(): Promise<void> {
  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await resetAndSeedDatabase();
    logger.info("Database wiped and re-seeded cleanly for testing.");
  } catch (err) {
    logger.error({ err }, "Database seed-reset failed");
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  void runCli();
}
