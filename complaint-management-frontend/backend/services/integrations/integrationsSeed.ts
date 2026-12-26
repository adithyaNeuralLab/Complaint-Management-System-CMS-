import crypto from "crypto";
import type { IErpConnector, IOutboundWebhook } from "../../models/integrationsModels";
import { encryptField } from "../security/fieldEncryptionService";

export const WEBHOOK_EVENT_CATALOGUE = [
  {
    event: "complaint.created",
    description: "Fired whenever a new complaint is filed via Web, Chat Bot, Public API, Email, or IoT.",
    samplePayload: { complaint_id: "CMP-2026-0101", category: "Hostel", priority: "High", status: "Pending" },
  },
  {
    event: "complaint.updated",
    description: "Fired when complaint status, assignee, priority, or threaded comments change.",
    samplePayload: { complaint_id: "CMP-2026-0101", status: "In Progress", assigned_to: "Vikram Menon" },
  },
  {
    event: "complaint.resolved",
    description: "Fired when an officer resolves a complaint with resolution notes.",
    samplePayload: { complaint_id: "CMP-2026-0101", status: "Resolved", resolution_date: "2026-12-26" },
  },
  {
    event: "complaint.escalated",
    description: "Fired when SLA engine or coordinator escalates a ticket to the next tier.",
    samplePayload: { complaint_id: "CMP-2026-0101", escalation_level: 2, status: "Escalated" },
  },
  {
    event: "sos.triggered",
    description: "Fired immediately on campus Emergency SOS alerts.",
    samplePayload: { complaint_id: "SOS-2026-0004", location: "Hostel Block B", priority: "High" },
  },
  {
    event: "appointment.scheduled",
    description: "Fired when a student/officer governance appointment is scheduled or confirmed.",
    samplePayload: { appointment_id: "APT-101", officer: "Dr. Kavita Rao", date: "2026-12-28" },
  },
  {
    event: "iot.alert",
    description: "Fired when an IoT sensor breaches a threshold or Z-score anomaly rule.",
    samplePayload: { deviceId: "SENS-WTR-B01", value: 9, ruleId: "IOT-RULE-01" },
  },
  {
    event: "erp.sync.completed",
    description: "Fired when a Moodle, REST, CSV, or SCIM directory sync finishes.",
    samplePayload: { connectorId: "ERP-MOODLE-01", created: 12, updated: 45, conflicts: 1 },
  },
  {
    event: "email.inbound.processed",
    description: "Fired when an inbound email creates a ticket or threads a reply.",
    samplePayload: { complaint_id: "CMP-2026-0101", action: "threaded_reply", from: "student@campus.edu" },
  },
  {
    event: "webhook.test",
    description: "Synthetic verification event emitted by the Admin 'Test Fire' button.",
    samplePayload: { test: true, message: "Campus CMS webhook verification ping" },
  },
] as const;

export const API_KEY_SCOPES = [
  { scope: "complaints:read", description: "Read complaints, status, and public ticket metadata" },
  { scope: "complaints:write", description: "File new complaints and post replies via /api/v1" },
  { scope: "analytics:read", description: "Read aggregate complaint statistics and SLA KPIs" },
  { scope: "calendar:read", description: "Access calendar sync metadata and event feeds" },
  { scope: "webhooks:manage", description: "List and test outbound webhook subscriptions" },
  { scope: "erp:sync", description: "Trigger ERP/LMS/SCIM directory synchronization" },
] as const;

export function getDefaultErpConnectors(): Array<Partial<IErpConnector>> {
  return [
    {
      connectorId: "ERP-MOODLE-01",
      name: "Campus Moodle LMS Connector",
      provider: "moodle",
      baseUrl: "https://lms.campus.example.edu/webservice/rest/server.php",
      authType: "bearer",
      encryptedCredential: "",
      scheduleCron: "0 */6 * * *",
      scheduleIntervalMinutes: 360,
      enabled: true,
      syncEntities: ["students", "faculty", "departments", "enrollments"],
      lastRunAt: null,
      lastRunStatus: "never",
      lastRunSummary: "Ready for initial Moodle sync",
      createdBy: "System",
    },
    {
      connectorId: "ERP-SCIM-01",
      name: "Campus Identity SCIM 2.0 Provisioner",
      provider: "scim",
      baseUrl: "https://idp.campus.example.edu/scim/v2",
      authType: "bearer",
      encryptedCredential: "",
      scheduleCron: "0 */2 * * *",
      scheduleIntervalMinutes: 120,
      enabled: true,
      syncEntities: ["students", "faculty", "departments"],
      lastRunAt: null,
      lastRunStatus: "never",
      lastRunSummary: "SCIM 2.0 endpoint /api/integrations/scim/v2/Users active",
      createdBy: "System",
    },
  ];
}

export function getDefaultOutboundWebhooks(): Array<Partial<IOutboundWebhook>> {
  const demoSecret = "whsec_campus_cms_demo_hmac_2026";
  return [
    {
      webhookId: "WH-OPS-01",
      name: "Campus Operations SIEM & Incident Bus",
      targetUrl: "https://hooks.campus-ops.example.edu/cms-events",
      events: ["complaint.created", "complaint.resolved", "complaint.escalated", "sos.triggered"],
      secretHash: crypto.createHash("sha256").update(demoSecret).digest("hex"),
      secretPreview: `${demoSecret.slice(0, 12)}...`,
      encryptedSecret: encryptField(demoSecret),
      enabled: true,
      retryPolicy: { maxAttempts: 3, backoffMs: 500 },
      failureCount: 0,
      lastDeliveredAt: null,
      createdBy: "System",
    },
  ];
}
