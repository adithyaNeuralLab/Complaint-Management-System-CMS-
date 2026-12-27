import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Complaint, NotificationLog } from "../../models";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("Mobile Companion & Offline-First PWA Backend (v4.14.0)", () => {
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

  it("serves mobile config, Android App Links assetlinks.json, and iOS Universal Links AASA", async () => {
    const cfgRes = await request(app).get("/api/mobile/config");
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.version).toBe("4.14.0");
    expect(cfgRes.body.deepLinkScheme).toBe("campus-cms://");
    expect(cfgRes.body.geofence.radiusMeters).toBeGreaterThanOrEqual(100);

    const androidLinks = await request(app).get("/.well-known/assetlinks.json");
    expect(androidLinks.status).toBe(200);
    expect(androidLinks.body[0].target.package_name).toBe("edu.campus.cms");

    const iosLinks = await request(app).get("/.well-known/apple-app-site-association");
    expect(iosLinks.status).toBe(200);
    expect(iosLinks.body.applinks.details[0].paths).toContain("/ticket/*");
  });

  it("registers FCM/APNs push tokens, manages department topics, broadcasts pushes, and unregisters cleanly", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const admin = await loginAs(app, "admin@campus.edu");

    // 1. Register Android FCM token
    const regAnd = await request(app)
      .post("/api/mobile/push/register")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        platform: "android",
        pushToken: "fcm_android_token_test_000123456789",
        deviceModel: "Pixel 9",
        topics: ["dept:hostel-residential"],
        biometricEnabled: true,
      });
    expect(regAnd.status).toBe(201);
    expect(regAnd.body.device.provider).toBe("fcm");
    expect(regAnd.body.device.topics).toContain("dept:hostel-residential");
    expect(regAnd.body.device.topics).toContain("dept:computer-science");

    // Upsert same token updates device metadata cleanly
    const upsertAnd = await request(app)
      .post("/api/mobile/push/register")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        platform: "android",
        pushToken: "fcm_android_token_test_000123456789",
        deviceModel: "Pixel 9 Pro",
        biometricEnabled: false,
      });
    expect(upsertAnd.status).toBe(201);
    expect(upsertAnd.body.device.deviceModel).toBe("Pixel 9 Pro");

    // 2. Register iOS APNs token
    const regIos = await request(app)
      .post("/api/mobile/push/register")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        platform: "ios",
        pushToken: "apns_ios_token_test_000987654321",
        deviceModel: "iPhone 16 Pro",
        topics: ["dept:hostel-residential"],
      });
    expect(regIos.status).toBe(201);
    expect(regIos.body.device.provider).toBe("apns");

    // 3. Update department topics for student device
    const topicRes = await request(app)
      .put("/api/mobile/push/topics")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        pushToken: "fcm_android_token_test_000123456789",
        topics: ["all-campus", "dept:hostel-residential", "dept:it-network-services"],
      });
    expect(topicRes.status).toBe(200);
    expect(topicRes.body.device.topics).toContain("dept:it-network-services");

    // 4. Student denied from broadcasting topic push (403)
    const studentDeny = await request(app)
      .post("/api/mobile/push/broadcast")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        topic: "dept:hostel-residential",
        title: "Unauthorized",
        body: "Should be blocked",
      });
    expect(studentDeny.status).toBe(403);

    // 5. Admin broadcasts to dept:hostel-residential -> reaches both Android (FCM) & iOS (APNs)
    const bcastRes = await request(app)
      .post("/api/mobile/push/broadcast")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        topic: "dept:hostel-residential",
        title: "Hostel Maintenance Alert",
        body: "Water tank maintenance scheduled at 3 PM",
        complaintId: "C001",
      });
    expect(bcastRes.status).toBe(200);
    expect(bcastRes.body.recipientDeviceCount).toBe(2);
    expect(bcastRes.body.deliveredByProvider.fcm).toBe(1);
    expect(bcastRes.body.deliveredByProvider.apns).toBe(1);
    expect(bcastRes.body.deepLink).toBe("campus-cms://ticket/C001");

    const pushLogs = await NotificationLog.find({ event: "mobile_topic:dept:hostel-residential" }).lean();
    expect(pushLogs.length).toBeGreaterThanOrEqual(2);

    // 6. List devices & unregister token
    const listDev = await request(app)
      .get("/api/mobile/push/devices")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(listDev.status).toBe(200);
    expect(listDev.body.devices.length).toBe(1);

    const unregRes = await request(app)
      .delete("/api/mobile/push/unregister")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ pushToken: "fcm_android_token_test_000123456789" });
    expect(unregRes.status).toBe(200);
    expect(unregRes.body.device.enabled).toBe(false);
  });

  it("validates campus GPS geofence inside and outside perimeter", async () => {
    const inside = await request(app)
      .post("/api/mobile/geofence/validate")
      .send({ lat: 12.9722, lng: 77.5951 });
    expect(inside.status).toBe(200);
    expect(inside.body.insideCampus).toBe(true);
    expect(inside.body.distanceMeters).toBeLessThan(1500);

    const outside = await request(app)
      .post("/api/mobile/geofence/validate")
      .send({ lat: 13.15, lng: 77.95 });
    expect(outside.status).toBe(200);
    expect(outside.body.insideCampus).toBe(false);
    expect(outside.body.distanceMeters).toBeGreaterThan(1500);
  });

  it("enforces explicit consent on live SOS GPS sharing, streams breadcrumbs, and stops cleanly", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const admin = await loginAs(app, "admin@campus.edu");

    // 1. Reject live SOS without explicit consent
    const noConsent = await request(app)
      .post("/api/mobile/sos/live-location/start")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        consentGranted: false,
        triggerMethod: "shake",
        lat: 12.9718,
        lng: 77.5949,
      });
    expect(noConsent.status).toBe(400);

    // 2. Start live SOS with explicit consent -> creates linked Emergency SOS complaint & active session
    const startRes = await request(app)
      .post("/api/mobile/sos/live-location/start")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        consentGranted: true,
        triggerMethod: "shake",
        sosType: "Security Emergency",
        lat: 12.9718,
        lng: 77.5949,
        accuracyMeters: 8,
      });
    expect(startRes.status).toBe(201);
    const sessionId = startRes.body.session.sessionId as string;
    const complaintId = startRes.body.session.complaintId as string;
    expect(sessionId).toMatch(/^SOSLOC-/);
    expect(startRes.body.geofence.insideCampus).toBe(true);

    const sosTicket = await Complaint.findOne({ complaint_id: complaintId }).lean();
    expect(sosTicket?.is_emergency).toBe(true);

    // 3. Stream updated GPS coordinates
    const patchRes = await request(app)
      .patch(`/api/mobile/sos/live-location/${sessionId}`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ lat: 12.9721, lng: 77.5952, accuracyMeters: 6, speed: 1.4 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.session.breadcrumbs).toHaveLength(2);

    // 4. Security/Admin sees active live sessions
    const activeList = await request(app)
      .get("/api/mobile/sos/live-sessions")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(activeList.status).toBe(200);
    expect(
      (activeList.body.sessions as Array<{ sessionId: string }>).some((s) => s.sessionId === sessionId)
    ).toBe(true);

    // 5. Stop sharing live location
    const stopRes = await request(app)
      .post(`/api/mobile/sos/live-location/${sessionId}/stop`)
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(stopRes.status).toBe(200);
    expect(stopRes.body.session.active).toBe(false);
    expect(stopRes.body.session.stoppedAt).toBeTruthy();
  });
});
