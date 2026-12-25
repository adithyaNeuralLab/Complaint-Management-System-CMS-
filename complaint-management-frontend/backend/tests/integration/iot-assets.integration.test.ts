import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  CampusAsset,
  Complaint,
  NotificationLog,
  SensorTelemetryBucket,
} from "../../models";
import { DEMO_IOT_DEVICE_API_KEY } from "../../services/iot";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("IoT Telemetry Ingestion, Anomaly Auto-Ticketing, Preventive Maintenance, Spare Parts, Floor Plans & Asset Lifecycle", () => {
  let app: Express;

  beforeAll(async () => {
    app = await startTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await stopTestContext();
  });

  it("ingests IoT webhook & MQTT bridge telemetry into time-series buckets and deduplicates anomaly auto-tickets", async () => {
    const coord = await loginAs(app, "coord@campus.edu");

    // 1. Register new IoT sensor -> returns one-time API key
    const regRes = await request(app)
      .post("/api/iot/devices")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({
        deviceId: "SENS-TMP-LAB9",
        name: "AI Lab 9 Cooling Sensor",
        sensorType: "temperature",
        unit: "°C",
        campusZone: "IT & Network Center",
        building: "IT & Network Center",
        roomCode: "LAB-9",
        assetCode: "AST-HVAC-LAB9",
      });
    expect(regRes.status).toBe(201);
    const deviceApiKey = regRes.body.deviceApiKey as string;
    expect(deviceApiKey).toMatch(/^cms-iot-/);

    // 2. Reject invalid device API key
    const badKey = await request(app)
      .post("/api/iot/ingest/webhook")
      .set("X-Device-Api-Key", "wrong-key")
      .send({ deviceId: "SENS-TMP-LAB9", value: 23.5 });
    expect(badKey.status).toBe(401);

    // 3. Normal readings stored in a single daily SensorTelemetryBucket
    for (const val of [22.1, 22.8, 23.0]) {
      const ok = await request(app)
        .post("/api/iot/ingest/webhook")
        .set("X-Device-Api-Key", deviceApiKey)
        .send({ deviceId: "SENS-TMP-LAB9", value: val });
      expect(ok.status).toBe(202);
      expect(ok.body.triggeredRules).toHaveLength(0);
    }

    const buckets = await SensorTelemetryBucket.find({ deviceId: "SENS-TMP-LAB9" }).lean();
    expect(buckets).toHaveLength(1);
    expect(buckets[0].sampleCount).toBe(3);

    // 4. Threshold breach (> 30°C) auto-creates linked ticket
    const breach1 = await request(app)
      .post("/api/iot/ingest/webhook")
      .set("X-Device-Api-Key", deviceApiKey)
      .send({ deviceId: "SENS-TMP-LAB9", value: 35.4 });
    expect(breach1.status).toBe(202);
    expect(breach1.body.triggeredRules[0].action).toBe("created_ticket");
    const createdTicketId = breach1.body.triggeredRules[0].complaintId as string;
    expect(createdTicketId).toMatch(/^C\d+/);

    // 5. Second consecutive breach deduplicates against the existing open ticket
    const breach2 = await request(app)
      .post("/api/iot/ingest/webhook")
      .set("X-Device-Api-Key", deviceApiKey)
      .send({ deviceId: "SENS-TMP-LAB9", value: 36.1 });
    expect(breach2.status).toBe(202);
    expect(breach2.body.triggeredRules[0].action).toBe("deduplicated_existing_ticket");
    expect(breach2.body.triggeredRules[0].complaintId).toBe(createdTicketId);

    // 6. MQTT broker bridge ingestion for seeded water_leak sensor
    const mqttRes = await request(app)
      .post("/api/iot/ingest/mqtt-bridge")
      .set("X-Mqtt-Bridge-Secret", "cms-mqtt-bridge-dev")
      .send({ topic: "campus/sensors/SENS-LEAK-B02/water_leak", value: 1 });
    expect(mqttRes.status).toBe(202);
    expect(mqttRes.body.deviceId).toBe("SENS-LEAK-B02");
    expect(mqttRes.body.triggeredRules.length).toBeGreaterThanOrEqual(1);

    // 7. Z-score anomaly rule on power sensor after baseline samples
    for (const normalKw of [40, 41, 39.5, 40.5, 41.2]) {
      await request(app)
        .post("/api/iot/ingest/webhook")
        .set("X-Device-Api-Key", DEMO_IOT_DEVICE_API_KEY)
        .send({ deviceId: "SENS-PWR-A01", value: normalKw });
    }
    const spikeRes = await request(app)
      .post("/api/iot/ingest/webhook")
      .set("X-Device-Api-Key", DEMO_IOT_DEVICE_API_KEY)
      .send({ deviceId: "SENS-PWR-A01", value: 120 });
    expect(spikeRes.status).toBe(202);
    expect(spikeRes.body.triggeredRules.some((r: { ruleId: string }) => r.ruleId === "IOT-RULE-07")).toBe(true);
  });

  it("generates Preventive Maintenance work orders, completes with photo+signature proof, and tracks Spare Parts & reorder alerts", async () => {
    const coord = await loginAs(app, "coord@campus.edu");

    // Generate due PM work orders from seeded CampusAsset records
    const genRes = await request(app)
      .post("/api/iot/work-orders/generate-due")
      .set("Authorization", `Bearer ${coord.accessToken}`);
    expect(genRes.status).toBe(201);
    expect(genRes.body.createdCount).toBeGreaterThanOrEqual(1);
    const workOrderId = genRes.body.workOrders[0].workOrderId as string;

    // Complete work order with photo proof, technician signature, and spare part usage
    const compRes = await request(app)
      .post(`/api/iot/work-orders/${workOrderId}/complete`)
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({
        photoUrl: "/uploads/pm-switch-photo.jpg",
        signatureText: "Suresh Babu — Signed",
        partsUsed: [{ sku: "SKU-AP-9200", quantity: 1 }],
      });
    expect(compRes.status).toBe(200);
    expect(compRes.body.workOrder.status).toBe("Completed");
    expect(compRes.body.workOrder.completionProof.signatureHash).toHaveLength(64);
    expect(compRes.body.workOrder.totalPartsCost).toBe(14500);

    // Consume spare part on an existing ticket C001 -> triggers reorder alert & updates ticket cost
    const consumeRes = await request(app)
      .post("/api/iot/spare-parts/SKU-VALVE-02/consume")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ quantity: 1, ticketOrWorkOrderId: "C001" });
    expect(consumeRes.status).toBe(200);
    expect(consumeRes.body.cost).toBe(890);
    expect(consumeRes.body.reorderTriggered).toBe(true);

    const updatedTicket = await Complaint.findOne({ complaint_id: "C001" }).lean();
    expect(updatedTicket?.estimated_cost).toBeGreaterThanOrEqual(890);

    const alerts = await NotificationLog.find({ event: "SPARE_PART_REORDER_ALERT" }).lean();
    expect(alerts.length).toBeGreaterThanOrEqual(1);
  });

  it("supports SVG/GeoJSON indoor floor-plan uploads and Asset Lifecycle depreciation, TCO & Replace-vs-Repair", async () => {
    const coord = await loginAs(app, "coord@campus.edu");

    // Upload GeoJSON indoor floor plan with script-stripped SVG check
    const fpRes = await request(app)
      .post("/api/iot/floor-plans")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({
        building: "Academic Block A",
        floorLabel: "Floor 3",
        campusZone: "Academic Block A",
        format: "svg",
        svgContent: '<svg viewBox="0 0 600 320"><script>alert(1)</script><rect width="100" height="50"/></svg>',
        rooms: [
          { roomCode: "AA-301", label: "Seminar Hall", category: "Classroom", x: 20, y: 20, w: 200, h: 120 },
        ],
      });
    expect(fpRes.status).toBe(201);
    expect(fpRes.body.floorPlan.svgContent).not.toContain("<script>");
    expect(fpRes.body.floorPlan.rooms[0].qrPayload).toContain("AA-301");

    // Create high-repair-cost aged asset to verify Replace Immediately recommendation
    await CampusAsset.create({
      assetCode: "AST-OLD-PRJ9",
      name: "Legacy Auditorium Projector",
      category: "Classroom",
      department: "Academic Facilities",
      location: "Main Auditorium",
      zone: "Academic Block A",
      purchaseDate: "2020-01-15",
      purchaseCost: 100000,
      usefulLifeYears: 5,
      salvageValue: 10000,
      repairCostTotal: 72000,
      status: "Needs Service",
    });

    const lifeRes = await request(app).get("/api/iot/assets/lifecycle");
    expect(lifeRes.status).toBe(200);
    expect(lifeRes.body.totals.assetCount).toBeGreaterThanOrEqual(2);
    const oldAsset = lifeRes.body.assets.find(
      (a: { assetCode: string }) => a.assetCode === "AST-OLD-PRJ9"
    );
    expect(oldAsset).toBeTruthy();
    expect(oldAsset.totalCostOfOwnership).toBe(172000);
    expect(oldAsset.recommendation).toBe("Replace Immediately");
  });
});
