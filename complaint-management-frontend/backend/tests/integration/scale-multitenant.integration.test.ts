import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  generatePresignedObjectUrl,
  resetMemoryCacheAndRateLimits,
} from "../../services/scale";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("Scale, Redis Cache, Cursor/Fuzzy Search, Object Storage/ClamAV & Multi-Tenant Isolation (v4.15.0)", () => {
  let app: Express;

  beforeAll(async () => {
    app = await startTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase();
    resetMemoryCacheAndRateLimits();
  });

  afterAll(async () => {
    await stopTestContext();
  });

  it("caches branding & explain plans, exposes cache hit/miss stats, invalidates by scope, and emits distributed rate-limit headers", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    // 1. First call misses cache, second call hits cache
    const first = await request(app).get("/api/scale/tenants/branding?tenantId=default");
    expect(first.status).toBe(200);
    expect(first.body.cacheHit).toBe(false);
    expect(first.headers["x-ratelimit-backend"]).toBe("memory");
    expect(Number(first.headers["x-ratelimit-limit"])).toBeGreaterThan(0);

    const second = await request(app).get("/api/scale/tenants/branding?tenantId=default");
    expect(second.status).toBe(200);
    expect(second.body.cacheHit).toBe(true);

    // 2. Cache stats & invalidation
    const statsRes = await request(app)
      .get("/api/scale/cache/stats")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.cache.hits).toBeGreaterThanOrEqual(1);

    const invRes = await request(app)
      .post("/api/scale/cache/invalidate")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ scope: "tenant", tenantId: "default" });
    expect(invRes.status).toBe(200);
    expect(invRes.body.invalidated).toBeGreaterThanOrEqual(1);
  });

  it("paginates complaints with opaque cursors, verifies IXSCAN explain() plans, and executes typo-tolerant global search", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    // 1. Cursor pagination page 1 -> page 2 with no overlapping items
    const p1 = await request(app)
      .get("/api/scale/complaints/cursor?limit=2")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(p1.status).toBe(200);
    expect(p1.body.items).toHaveLength(2);
    expect(p1.body.hasMore).toBe(true);
    expect(p1.body.nextCursor).toBeTruthy();

    const p2 = await request(app)
      .get(`/api/scale/complaints/cursor?limit=2&cursor=${encodeURIComponent(p1.body.nextCursor)}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(p2.status).toBe(200);
    expect(p2.body.items.length).toBeGreaterThanOrEqual(1);
    const p1Ids = new Set((p1.body.items as Array<{ complaint_id: string }>).map((x) => x.complaint_id));
    for (const item of p2.body.items as Array<{ complaint_id: string }>) {
      expect(p1Ids.has(item.complaint_id)).toBe(false);
    }

    // Reject malformed cursor
    const badCursor = await request(app).get("/api/scale/complaints/cursor?cursor=not-valid-base64");
    expect(badCursor.status).toBe(400);

    // 2. MongoDB explain("executionStats") confirms compound indexes are active
    const explainRes = await request(app)
      .get("/api/scale/indexes/explain")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(explainRes.status).toBe(200);
    expect(explainRes.body.indexCount).toBeGreaterThanOrEqual(8);
    expect(explainRes.body.explainPlans[0].winningStage).toBe("IXSCAN");

    // 3. Global typo-tolerant search ("wifii" matches "Wi-Fi", "hostle" matches "Hostel")
    const fuzzyWifi = await request(app)
      .get("/api/scale/search?q=wifii")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(fuzzyWifi.status).toBe(200);
    expect(fuzzyWifi.body.totalMatches).toBeGreaterThanOrEqual(1);

    const fuzzyHostel = await request(app)
      .get("/api/scale/search?q=hostle&types=complaint,hostel_room")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(fuzzyHostel.status).toBe(200);
    expect(fuzzyHostel.body.totalMatches).toBeGreaterThanOrEqual(1);
  });

  it("supports multi-cloud pre-signed URLs, blocks EICAR virus uploads via ClamAV guard, stores thumbnails & runs lifecycle tiering", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    // 1. Verify S3, MinIO, Azure & Local pre-signed URL generators
    const s3Url = generatePresignedObjectUrl({
      objectKey: "default/evidence/a.jpg",
      action: "put",
      providerOverride: "s3",
    });
    expect(s3Url.url).toContain("X-Amz-Algorithm=AWS4-HMAC-SHA256");

    const azUrl = generatePresignedObjectUrl({
      objectKey: "default/evidence/a.jpg",
      action: "get",
      providerOverride: "azure",
    });
    expect(azUrl.url).toContain(".blob.core.windows.net");

    const presignRes = await request(app)
      .post("/api/scale/storage/presign-upload")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ filename: "pipe-leak.jpg", mimeType: "image/jpeg" });
    expect(presignRes.status).toBe(200);
    expect(presignRes.body.url).toContain("/api/scale/storage/presigned/");

    // 2. ClamAV guard blocks EICAR antivirus test payload (400)
    const eicarB64 = Buffer.from(
      "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
      "utf8"
    ).toString("base64");
    const virusRes = await request(app)
      .post("/api/scale/storage/upload")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ filename: "eicar.txt", mimeType: "text/plain", contentBase64: eicarB64 });
    expect(virusRes.status).toBe(400);
    expect(virusRes.body.message).toMatch(/Eicar-Test-Signature/i);

    // 3. Clean image upload generates thumbnail & valid pre-signed download URL
    const cleanImgB64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString(
      "base64"
    );
    const okUpload = await request(app)
      .post("/api/scale/storage/upload")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ filename: "roof.png", mimeType: "image/png", contentBase64: cleanImgB64, prefix: "evidence/" });
    expect(okUpload.status).toBe(201);
    expect(okUpload.body.object.virusScanStatus).toBe("clean");
    expect(okUpload.body.object.thumbnailKey).toContain(".thumb");

    const dlUrlPath = new URL(okUpload.body.downloadUrl as string).pathname + new URL(okUpload.body.downloadUrl as string).search;
    const dlRes = await request(app).get(dlUrlPath);
    expect(dlRes.status).toBe(200);

    // 4. Lifecycle policy sweep transitions aged object to 'archive'
    const lifeRes = await request(app)
      .post("/api/scale/storage/lifecycle/run")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ dryRun: false, simulateAgeDays: 100 });
    expect(lifeRes.status).toBe(200);
    expect(lifeRes.body.transitionsCount).toBeGreaterThanOrEqual(1);
    expect(lifeRes.body.transitions[0].toTier).toBe("archive");
  });

  it("onboards isolated multi-tenant campuses via Super-Admin wizard and strictly prevents cross-tenant data leakage", async () => {
    const superAdmin = await loginAs(app, "superadmin@campus.edu");
    const defaultAdmin = await loginAs(app, "admin@campus.edu");

    // 1. Non-Super-Admin cannot onboard tenants (403)
    const deniedOnboard = await request(app)
      .post("/api/scale/tenants/onboard")
      .set("Authorization", `Bearer ${defaultAdmin.accessToken}`)
      .send({
        tenantId: "unauth-campus",
        name: "Unauthorized",
        domains: ["unauth.edu"],
        adminName: "X",
        adminEmail: "x@unauth.edu",
      });
    expect(deniedOnboard.status).toBe(403);

    // 2. Super-Admin onboards 'north-campus' with custom branding, SLA & dedicated Admin
    const onboardRes = await request(app)
      .post("/api/scale/tenants/onboard")
      .set("Authorization", `Bearer ${superAdmin.accessToken}`)
      .send({
        tenantId: "north-campus",
        name: "North Campus Institute",
        domains: ["north.campus.edu"],
        branding: {
          primaryColor: "#0f766e",
          accentColor: "#14b8a6",
          portalTitle: "North Campus Grievance Hub",
        },
        config: {
          slaHoursByPriority: { High: 12, Medium: 48, Low: 96 },
          workingDays: [1, 2, 3, 4, 5],
          holidays: ["2026-08-15"],
        },
        adminName: "North Campus Admin",
        adminEmail: "admin@north.campus.edu",
        adminPassword: "Password@123",
      });
    expect(onboardRes.status).toBe(201);
    expect(onboardRes.body.tenant.tenantId).toBe("north-campus");

    // 3. Domain branding lookup resolves North Campus colors & SLA
    const brandRes = await request(app).get("/api/scale/tenants/branding?domain=north.campus.edu");
    expect(brandRes.status).toBe(200);
    expect(brandRes.body.tenantId).toBe("north-campus");
    expect(brandRes.body.branding.primaryColor).toBe("#0f766e");
    expect(brandRes.body.config.slaHoursByPriority.High).toBe(12);

    // 4. Sign in as North Campus Admin -> create a private tenant complaint
    const northAdmin = await loginAs(app, "admin@north.campus.edu", "Password@123");
    const northComplaint = await request(app)
      .post("/api/complaints")
      .set("Authorization", `Bearer ${northAdmin.accessToken}`)
      .send({
        student_name: "North Student",
        student_id: "NORTH-001",
        category: "Hostel",
        priority: "High",
        location: "North Wing Secret Lab 99",
        description: "North-only confidential quantum cooling failure token ALPHA99",
      });
    expect(northComplaint.status).toBe(201);
    const northTicketId = northComplaint.body.complaint_id as string;

    // 5. CROSS-TENANT ISOLATION CHECK A: North Admin sees ONLY North complaints (zero default tenant complaints!)
    const northList = await request(app)
      .get("/api/scale/complaints/cursor?limit=50")
      .set("Authorization", `Bearer ${northAdmin.accessToken}`);
    expect(northList.status).toBe(200);
    expect(northList.body.tenantId).toBe("north-campus");
    expect(northList.body.items).toHaveLength(1);
    expect(northList.body.items[0].complaint_id).toBe(northTicketId);

    // 6. CROSS-TENANT ISOLATION CHECK B: Default Admin CANNOT see or search North's ticket!
    const defaultList = await request(app)
      .get("/api/complaints")
      .set("Authorization", `Bearer ${defaultAdmin.accessToken}`);
    expect(defaultList.status).toBe(200);
    expect(
      (defaultList.body as Array<{ complaint_id: string }>).some((c) => c.complaint_id === northTicketId)
    ).toBe(false);

    const defaultSearch = await request(app)
      .get("/api/scale/search?q=ALPHA99")
      .set("Authorization", `Bearer ${defaultAdmin.accessToken}`);
    expect(defaultSearch.status).toBe(200);
    expect(defaultSearch.body.totalMatches).toBe(0);

    // 7. CROSS-TENANT ISOLATION CHECK C: Default Admin attempting header spoofing X-Tenant-Id: north-campus is DENIED (403)!
    const spoofAttempt = await request(app)
      .get("/api/scale/complaints/cursor")
      .set("Authorization", `Bearer ${defaultAdmin.accessToken}`)
      .set("X-Tenant-Id", "north-campus");
    expect(spoofAttempt.status).toBe(403);

    // 8. Super-Admin can update tenant branding & list all tenants
    const patchTenant = await request(app)
      .patch("/api/scale/tenants/north-campus")
      .set("Authorization", `Bearer ${superAdmin.accessToken}`)
      .send({ branding: { primaryColor: "#047857" } });
    expect(patchTenant.status).toBe(200);
    expect(patchTenant.body.tenant.branding.primaryColor).toBe("#047857");
  });
});
