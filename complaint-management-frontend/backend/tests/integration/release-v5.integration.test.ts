import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { evaluateFeatureFlag } from "../../services/release";
import { captureBackendException, getObservabilityStatus } from "../../utils/observability";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("v5.0.0 Grand Launch: OpenTelemetry Tracing, Sentry, What's New & DB Feature Flags", () => {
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

  it("reports v5.0.0 metadata and propagates W3C OpenTelemetry traceparent & X-Trace-Id headers", async () => {
    const infoRes = await request(app).get("/api/info");
    expect(infoRes.status).toBe(200);
    expect(infoRes.body.version).toBe("5.0.0");
    expect(infoRes.headers["x-trace-id"]).toMatch(/^[a-f0-9]{32}$/);
    expect(infoRes.headers.traceparent).toMatch(/^00-[a-f0-9]{32}-[a-f0-9]{16}-01$/);

    const liveRes = await request(app)
      .get("/api/health/live")
      .set("traceparent", "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01");
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.version).toBe("5.0.0");
    expect(liveRes.headers["x-trace-id"]).toBe("4bf92f3577b34da6a3ce929d0e0e4736");

    const captured = captureBackendException(new Error("Synthetic SRE smoke exception"), {
      route: "/api/info",
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
    });
    expect(captured.captured).toBe(true);
    expect(getObservabilityStatus().openTelemetry.serviceName).toBeTruthy();
  });

  it("serves What's New v5.0.0 changelog and enforces RBAC on observability status", async () => {
    const wnRes = await request(app).get("/api/release/whats-new");
    expect(wnRes.status).toBe(200);
    expect(wnRes.body.version).toBe("5.0.0");
    expect(Array.isArray(wnRes.body.highlights)).toBe(true);
    expect(wnRes.body.highlights.length).toBeGreaterThanOrEqual(3);

    const student = await loginAs(app, "student@campus.edu");
    const denied = await request(app)
      .get("/api/release/observability/status")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(denied.status).toBe(403);

    const admin = await loginAs(app, "admin@campus.edu");
    const allowed = await request(app)
      .get("/api/release/observability/status")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.openTelemetry).toBeDefined();
    expect(allowed.body.sentry).toBeDefined();
  });

  it("supports DB-backed Feature Flags CRUD, RBAC enforcement, and deterministic rollout evaluation", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const admin = await loginAs(app, "admin@campus.edu");

    // 1. Seeded flags evaluate cleanly for Student (staff-only clustering flag evaluates false)
    const studentFlags = await request(app)
      .get("/api/release/flags")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(studentFlags.status).toBe(200);
    expect(studentFlags.body.flags.length).toBeGreaterThanOrEqual(8);
    expect(studentFlags.body.evaluated.command_palette).toBe(true);
    expect(studentFlags.body.evaluated.smart_triage_clustering).toBe(false);

    // 2. Student cannot mutate flags
    const studentCreate = await request(app)
      .post("/api/release/flags")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ key: "beta_student_denied", name: "Denied Flag", enabled: true });
    expect(studentCreate.status).toBe(403);

    // 3. Admin creates, updates, evaluates, and deletes a feature flag
    const created = await request(app)
      .post("/api/release/flags")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        key: "canary_dark_dashboard",
        name: "Canary Dark Dashboard",
        description: "Progressive rollout test flag",
        enabled: true,
        rolloutPercent: 100,
        allowedRoles: ["Administrator"],
        allowedTenants: ["default"],
      });
    expect(created.status).toBe(201);
    expect(created.body.flag.key).toBe("canary_dark_dashboard");

    const updated = await request(app)
      .put("/api/release/flags/canary_dark_dashboard")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ enabled: false, rolloutPercent: 50 });
    expect(updated.status).toBe(200);
    expect(updated.body.flag.enabled).toBe(false);
    expect(updated.body.flag.rolloutPercent).toBe(50);

    const missingPut = await request(app)
      .put("/api/release/flags/does_not_exist_flag")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ enabled: true });
    expect(missingPut.status).toBe(404);

    const deleted = await request(app)
      .delete("/api/release/flags/canary_dark_dashboard")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body.deleted).toBe("canary_dark_dashboard");

    const missingDelete = await request(app)
      .delete("/api/release/flags/canary_dark_dashboard")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(missingDelete.status).toBe(404);

    // 4. Deterministic unit evaluation checks (disabled, role, tenant, 0%, 100%, percentage)
    expect(
      evaluateFeatureFlag(
        { key: "k", enabled: false, rolloutPercent: 100, allowedRoles: [], allowedTenants: [] },
        { userEmail: "a@campus.edu" }
      )
    ).toBe(false);
    expect(
      evaluateFeatureFlag(
        {
          key: "k",
          enabled: true,
          rolloutPercent: 100,
          allowedRoles: ["Administrator"],
          allowedTenants: ["default"],
        },
        { userEmail: "a@campus.edu", role: "Administrator", tenantId: "other-campus" }
      )
    ).toBe(false);
    expect(
      evaluateFeatureFlag(
        { key: "k", enabled: true, rolloutPercent: 0, allowedRoles: [], allowedTenants: [] },
        { userEmail: "a@campus.edu" }
      )
    ).toBe(false);
    const firstPct = evaluateFeatureFlag(
      { key: "gradual", enabled: true, rolloutPercent: 50, allowedRoles: [], allowedTenants: [] },
      { userEmail: "student@campus.edu" }
    );
    const secondPct = evaluateFeatureFlag(
      { key: "gradual", enabled: true, rolloutPercent: 50, allowedRoles: [], allowedTenants: [] },
      { userEmail: "student@campus.edu" }
    );
    expect(firstPct).toBe(secondPct);
  });
});
