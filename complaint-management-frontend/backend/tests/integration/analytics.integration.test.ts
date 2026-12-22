import type { Express } from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Complaint, SavedAnalyticsReport } from "../../models";
import { escapeCsvCell } from "../../services/analytics";
import {
  resetNotificationProviderOverrides,
  setNotificationProviderOverrides,
} from "../../services/notifications/providers";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("Enterprise Analytics Suite, Forecasting, Custom Report Builder, NL BI & Prometheus/Grafana", () => {
  let app: Express;

  beforeAll(async () => {
    app = await startTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterEach(() => {
    resetNotificationProviderOverrides();
  });

  afterAll(async () => {
    await stopTestContext();
  });

  it("creates analytics compound indexes on Complaint and computes the full enterprise dashboard", async () => {
    await Complaint.syncIndexes();
    const indexes = await Complaint.collection.indexes();
    const indexKeys = indexes.map((idx) => Object.keys(idx.key || {}).join(","));
    expect(indexKeys).toContain("is_archived,status,date_submitted");
    expect(indexKeys).toContain("is_archived,category,campus_zone");
    expect(indexKeys).toContain("is_archived,department,status");

    const res = await request(app).get("/api/analytics/dashboard");
    expect(res.status).toBe(200);
    expect(res.body.kpis.total).toBeGreaterThan(0);
    expect(typeof res.body.kpis.slaCompliancePct).toBe("number");
    expect(Array.isArray(res.body.backlogAgeing)).toBe(true);
    expect(res.body.backlogAgeing).toHaveLength(5);
    expect(Array.isArray(res.body.categoryZoneHeatmap)).toBe(true);
    expect(res.body.categoryZoneHeatmap.length).toBeGreaterThan(0);
    expect(Array.isArray(res.body.hourlyDayPattern)).toBe(true);
    expect(res.body.hourlyDayPattern).toHaveLength(42); // 7 days * 6 4-hour slots
    expect(res.body.slaFunnel.map((s: { stage: string }) => s.stage)).toContain(
      "Resolved Within SLA"
    );
    expect(res.body.escalationWaterfall.length).toBeGreaterThanOrEqual(5);
    expect(res.body.cohorts.departmentVsDepartment.length).toBeGreaterThan(0);
    expect(res.body.cohorts.semesterVsSemester.length).toBeGreaterThan(0);

    // Filtered dashboard query
    const filtered = await request(app).get("/api/analytics/dashboard?category=Hostel");
    expect(filtered.status).toBe(200);
    expect(filtered.body.kpis.total).toBeLessThanOrEqual(res.body.kpis.total);
  });

  it("computes seasonal time-series forecasts with confidence bands and staffing recommendations", async () => {
    const res = await request(app).get(
      "/api/analytics/forecast?category=All&horizonDays=14&historyDays=30"
    );
    expect(res.status).toBe(200);
    expect(res.body.horizonDays).toBe(14);
    expect(res.body.series.length).toBeGreaterThanOrEqual(14);

    const futurePoints = res.body.series.filter((p: { isForecast: boolean }) => p.isForecast);
    expect(futurePoints).toHaveLength(14);
    for (const pt of futurePoints) {
      expect(pt.yhatLower).toBeLessThanOrEqual(pt.yhat);
      expect(pt.yhat).toBeLessThanOrEqual(pt.yhatUpper);
    }
    expect(res.body.peakForecastDay).toBeTruthy();
    expect(Array.isArray(res.body.staffingRecommendations)).toBe(true);
    expect(res.body.staffingRecommendations.length).toBeGreaterThan(0);
    expect(["Adequate", "Tight", "Understaffed"]).toContain(
      res.body.staffingRecommendations[0].status
    );
  });

  it("supports chart slice drill-down while enforcing confidentiality redaction", async () => {
    const admin = await loginAs(app, "admin@campus.edu");
    const student = await loginAs(app, "student@campus.edu");

    await Complaint.create({
      complaint_id: "C990",
      student_name: "Private Reporter",
      student_email: "other@campus.edu",
      category: "Safety & Ethics",
      department: "Campus Security",
      campus_zone: "Hostel Block B",
      location: "Block B",
      description: "Confidential harassment matter",
      priority: "High",
      status: "Pending",
      is_confidential: true,
      date_submitted: "2026-12-10",
    });

    const studentRes = await request(app)
      .get("/api/analytics/drilldown?category=Safety%20%26%20Ethics")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(studentRes.status).toBe(200);
    expect(
      studentRes.body.tickets.some((t: { complaint_id: string }) => t.complaint_id === "C990")
    ).toBe(false);

    const adminRes = await request(app)
      .get("/api/analytics/drilldown?category=Safety%20%26%20Ethics")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(adminRes.status).toBe(200);
    expect(
      adminRes.body.tickets.some((t: { complaint_id: string }) => t.complaint_id === "C990")
    ).toBe(true);
  });

  it("compiles natural-language analytics into safe validated query plans and blocks injection attempts", async () => {
    const nl1 = await request(app)
      .post("/api/analytics/nl-query")
      .send({ question: "Show hostel complaints last month by status" });
    expect(nl1.status).toBe(200);
    expect(nl1.body.safeQueryPlan.dimension).toBe("status");
    expect(nl1.body.safeQueryPlan.filters.category).toBe("Hostel");
    expect(nl1.body.safeQueryPlan.filters.dateFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Array.isArray(nl1.body.rows)).toBe(true);

    const nl2 = await request(app)
      .post("/api/analytics/nl-query")
      .send({ question: "Average resolution time by department" });
    expect(nl2.status).toBe(200);
    expect(nl2.body.safeQueryPlan.dimension).toBe("department");
    expect(nl2.body.safeQueryPlan.metric).toBe("avg_resolution_hours");

    // Unsafe raw query / NoSQL injection attempts must be rejected
    const injection1 = await request(app)
      .post("/api/analytics/nl-query")
      .send({ question: "Show complaints where $where: function(){ return true }" });
    expect(injection1.status).toBe(400);

    const injection2 = await request(app)
      .post("/api/analytics/nl-query")
      .send({ question: "db.complaints.drop(); show all" });
    expect(injection2.status).toBe(400);
  });

  it("supports No-Code Custom Report Builder CRUD, share, clone, cron email delivery, and RBAC denial", async () => {
    const admin = await loginAs(app, "admin@campus.edu");
    const coord = await loginAs(app, "coord@campus.edu");
    const student = await loginAs(app, "student@campus.edu");

    const sentMails: Array<{ to?: string; subject?: string }> = [];
    setNotificationProviderOverrides({
      smtpTransport: {
        sendMail: vi.fn(async (mail) => {
          sentMails.push({ to: mail.to, subject: mail.subject });
          return { messageId: "msg-analytics-1" };
        }),
      },
    });

    // Seeded reports exist
    const listRes = await request(app)
      .get("/api/analytics/reports")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.reports.length).toBeGreaterThanOrEqual(2);

    // Ad-hoc preview
    const previewRes = await request(app)
      .post("/api/analytics/reports/preview")
      .send({ dimension: "department", metric: "sla_compliance_pct", chartType: "bar", filters: {} });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.rows.length).toBeGreaterThan(0);

    // RBAC denial: Student cannot save reports
    const studentCreate = await request(app)
      .post("/api/analytics/reports")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        name: "Unauthorized Student Report",
        dimension: "category",
        metric: "count",
        chartType: "bar",
      });
    expect(studentCreate.status).toBe(403);

    // Admin creates a scheduled custom report
    const createRes = await request(app)
      .post("/api/analytics/reports")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        name: "Weekly Hostel SLA Audit",
        description: "Auto-emailed to HOD",
        dimension: "status",
        metric: "count",
        chartType: "pie",
        filters: { category: "Hostel" },
        isShared: true,
        schedule: {
          enabled: true,
          frequency: "weekly",
          dayOfWeek: 1,
          dayOfMonth: 1,
          hourUtc: 8,
          format: "excel",
          recipients: ["hod@campus.edu", "admin@campus.edu"],
        },
      });
    expect(createRes.status).toBe(201);
    const reportId = createRes.body.report.report_id as string;

    // Update report
    const patchRes = await request(app)
      .patch(`/api/analytics/reports/${reportId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ name: "Weekly Hostel SLA Audit v2" });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.report.name).toBe("Weekly Hostel SLA Audit v2");

    // Clone report
    const cloneRes = await request(app)
      .post(`/api/analytics/reports/${reportId}/clone`)
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ name: "Coordinator Clone" });
    expect(cloneRes.status).toBe(201);
    expect(cloneRes.body.report.clonedFrom).toBe(reportId);

    // RBAC: Coordinator cannot trigger HOD/Admin scheduled email dispatch
    const coordDispatch = await request(app)
      .post(`/api/analytics/reports/${reportId}/run-schedule`)
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({});
    expect(coordDispatch.status).toBe(403);

    // Admin triggers scheduled email dispatch
    const dispatchRes = await request(app)
      .post(`/api/analytics/reports/${reportId}/run-schedule`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({});
    expect(dispatchRes.status).toBe(200);
    expect(dispatchRes.body.delivery.format).toBe("excel");
    expect(dispatchRes.body.delivery.recipients).toHaveLength(2);
    expect(sentMails).toHaveLength(2);
    expect(sentMails[0].subject).toContain("[Campus CMS EXCEL Report]");

    // Make report due and verify run-due sweep
    await SavedAnalyticsReport.updateOne(
      { report_id: reportId },
      { $set: { "schedule.nextRunAt": "2020-01-01T00:00:00.000Z" } }
    );
    const sweepRes = await request(app)
      .post("/api/analytics/schedules/run-due")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(sweepRes.status).toBe(200);
    expect(sweepRes.body.executedCount).toBeGreaterThanOrEqual(1);

    // Formula-safe CSV export helper
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");

    // Delete report
    const delRes = await request(app)
      .delete(`/api/analytics/reports/${reportId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);
  });

  it("exposes Prometheus /metrics exposition format and importable Grafana dashboard JSON", async () => {
    const metricsRes = await request(app).get("/metrics");
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.headers["content-type"]).toContain("text/plain");
    expect(metricsRes.text).toContain("# TYPE cms_complaints_total gauge");
    expect(metricsRes.text).toContain("cms_sla_compliance_percent");
    expect(metricsRes.text).toContain("cms_mttr_hours");
    expect(metricsRes.text).toContain("cms_mtta_hours");
    expect(metricsRes.text).toContain('cms_http_requests_total{status_class="2xx"}');

    const promApiRes = await request(app).get("/api/analytics/prometheus");
    expect(promApiRes.status).toBe(200);
    expect(promApiRes.text).toContain("cms_complaints_by_category");

    const grafanaRes = await request(app).get("/api/analytics/grafana-dashboard");
    expect(grafanaRes.status).toBe(200);
    expect(grafanaRes.body.schemaVersion).toBe(39);
    expect(grafanaRes.body.uid).toBe("campus-cms-analytics-v49");
    expect(Array.isArray(grafanaRes.body.panels)).toBe(true);
    expect(grafanaRes.body.panels.length).toBeGreaterThanOrEqual(6);
  });
});
