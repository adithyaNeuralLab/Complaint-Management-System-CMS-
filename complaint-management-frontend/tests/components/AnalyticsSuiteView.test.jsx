import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnalyticsSuiteView } from "../../src/components/AnalyticsSuiteView.jsx";
import { analyticsApi } from "../../src/services/apiClient.js";

const SAMPLE_DASHBOARD = {
  generatedAt: "2026-12-22T10:00:00.000Z",
  kpis: {
    total: 12,
    open: 5,
    resolved: 7,
    overdue: 2,
    mttrHours: 16.5,
    mttaHours: 1.8,
    slaCompliancePct: 83,
  },
  backlogAgeing: [
    { bucket: "0-24h", count: 2, overdueCount: 0 },
    { bucket: "1-3d", count: 2, overdueCount: 1 },
    { bucket: "3-7d", count: 1, overdueCount: 1 },
  ],
  categoryZoneHeatmap: [
    { category: "Hostel", zone: "Hostel Block B", count: 4, overdueCount: 1 },
    { category: "IT & Wi-Fi", zone: "Central Library", count: 3, overdueCount: 1 },
  ],
  hourlyDayPattern: [{ day: "Mon", hourSlot: "08-12", count: 4 }],
  slaFunnel: [
    { stage: "Filed", count: 12, pct: 100 },
    { stage: "Resolved Within SLA", count: 6, pct: 50 },
  ],
  escalationWaterfall: [
    { step: "Total Filed", value: 12, kind: "base" },
    { step: "Resolved Tier 0", value: 7, kind: "positive" },
  ],
  cohorts: {
    departmentVsDepartment: [
      { department: "Hostel & Residential", total: 6, resolved: 4, overdue: 1, slaCompliancePct: 83 },
    ],
    semesterVsSemester: [
      { semester: "2026 Fall", total: 12, resolved: 7, slaCompliancePct: 83 },
    ],
  },
};

const SAMPLE_FORECAST = {
  category: "All",
  horizonDays: 14,
  model: "Prophet-Style Additive Trend + 7-Day Campus Seasonality",
  trendSlopePerDay: 0.05,
  projectedTotalVolume: 21.4,
  peakForecastDay: { date: "2026-12-28", yhat: 2.3, yhatUpper: 3.7 },
  series: [
    { date: "2026-12-21", dayOfWeek: "Mon", actual: 2, yhat: 1.8, yhatLower: 1.0, yhatUpper: 2.6, isForecast: false },
    { date: "2026-12-28", dayOfWeek: "Mon", actual: null, yhat: 2.3, yhatLower: 1.1, yhatUpper: 3.7, isForecast: true },
  ],
  staffingRecommendations: [
    {
      category: "Hostel",
      projectedWeeklyTickets: 9.5,
      estimatedWeeklyHours: 23.8,
      currentActiveOfficers: 1,
      currentWeeklyCapacityTickets: 12,
      recommendedOfficers: 1,
      status: "Tight",
      guidance: "Schedule backup coordinator on Mon–Wed mornings.",
    },
  ],
};

describe("AnalyticsSuiteView (Recharts Dashboard, Forecasting, Report Builder, NL BI & Prometheus/Grafana)", () => {
  beforeEach(() => {
    vi.spyOn(analyticsApi, "getDashboard").mockResolvedValue(SAMPLE_DASHBOARD);
    vi.spyOn(analyticsApi, "getForecast").mockResolvedValue(SAMPLE_FORECAST);
    vi.spyOn(analyticsApi, "getDrilldown").mockResolvedValue({
      total: 1,
      tickets: [
        {
          complaint_id: "C001",
          category: "Hostel",
          campus_zone: "Hostel Block B",
          status: "In Progress",
          priority: "High",
          date_submitted: "2026-12-01",
        },
      ],
    });
    vi.spyOn(analyticsApi, "listReports").mockResolvedValue({
      reports: [
        {
          report_id: "RPT-DEFAULT-01",
          name: "Weekly Campus Category & SLA Overview",
          dimension: "category",
          metric: "count",
          chartType: "bar",
          isShared: true,
          schedule: { enabled: true, frequency: "weekly", format: "pdf", recipients: ["hod@campus.edu"] },
        },
      ],
    });
    vi.spyOn(analyticsApi, "previewReport").mockResolvedValue({
      rows: [{ label: "Hostel", value: 4, count: 4, resolvedCount: 2, overdueCount: 1, slaCompliancePct: 75 }],
    });
    vi.spyOn(analyticsApi, "createReport").mockResolvedValue({
      report: {
        report_id: "RPT-NEW-1",
        name: "Custom Campus SLA Breakdown",
        dimension: "category",
        metric: "count",
        chartType: "bar",
        isShared: true,
      },
    });
    vi.spyOn(analyticsApi, "cloneReport").mockResolvedValue({
      report: {
        report_id: "RPT-CLONE-1",
        name: "Weekly Campus Category & SLA Overview (Copy)",
        dimension: "category",
        metric: "count",
        chartType: "bar",
        isShared: false,
      },
    });
    vi.spyOn(analyticsApi, "runReportSchedule").mockResolvedValue({
      delivery: { format: "pdf", recipients: [{ email: "hod@campus.edu", status: "sent" }] },
    });
    vi.spyOn(analyticsApi, "runNlQuery").mockResolvedValue({
      question: "Show hostel complaints last month by status",
      safeQueryPlan: {
        dimension: "status",
        metric: "count",
        chartType: "bar",
        filters: { category: "Hostel" },
        explanation: "Validated query plan: metric 'count' grouped by 'status' with filters (category=Hostel).",
        interpretedTokens: ["category=Hostel", "groupBy=status"],
      },
      rows: [{ label: "In Progress", value: 3, count: 3, resolvedCount: 0, overdueCount: 1, slaCompliancePct: 67 }],
      totalMatched: 3,
    });
    vi.spyOn(analyticsApi, "getPrometheusMetrics").mockResolvedValue(
      "# TYPE cms_complaints_total gauge\ncms_complaints_total 12\n"
    );
    vi.spyOn(analyticsApi, "getGrafanaDashboard").mockResolvedValue({
      title: "Campus CMS",
      uid: "campus-cms-analytics-v49",
      schemaVersion: 39,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders Executive Dashboard KPIs and opens the Drill-Down drawer on heatmap cell click", async () => {
    const onOpenTicket = vi.fn();
    render(
      <AnalyticsSuiteView
        complaints={[]}
        currentUser={{ role: "Administrator", email: "admin@campus.edu" }}
        accessToken="tok"
        demoMode={false}
        onOpenTicket={onOpenTicket}
        onToast={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("16.5h")).toBeTruthy();
      expect(screen.getByText("1.8h")).toBeTruthy();
      expect(screen.getByText("83%")).toBeTruthy();
    });

    fireEvent.click(screen.getByText("Hostel Block B").closest("button"));

    await waitFor(() => {
      expect(screen.getByText(/Drill-Down: Hostel · Hostel Block B/i)).toBeTruthy();
      expect(screen.getByText("C001")).toBeTruthy();
    });

    fireEvent.click(screen.getByText("C001"));
    expect(onOpenTicket).toHaveBeenCalledWith("C001");
  });

  it("switches to Forecasting & Staffing and displays projected volume and staffing guidance", async () => {
    render(
      <AnalyticsSuiteView
        complaints={[]}
        currentUser={{ role: "Administrator" }}
        accessToken="tok"
        demoMode={false}
        onToast={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: /Forecasting & Staffing/i }));

    await waitFor(() => {
      expect(screen.getByText("21.4")).toBeTruthy();
      expect(screen.getByText(/Schedule backup coordinator/i)).toBeTruthy();
    });
  });

  it("supports Custom Report Builder preview, save, clone, and scheduled send-now", async () => {
    const onToast = vi.fn();
    render(
      <AnalyticsSuiteView
        complaints={[]}
        currentUser={{ role: "Administrator", email: "admin@campus.edu" }}
        accessToken="tok"
        demoMode={false}
        onToast={onToast}
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: /Custom Report Builder/i }));

    await waitFor(() => {
      expect(screen.getByText("Weekly Campus Category & SLA Overview")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Preview Chart/i }));
    await waitFor(() => expect(analyticsApi.previewReport).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: /Save Report/i }));
    await waitFor(() => expect(analyticsApi.createReport).toHaveBeenCalled());

    fireEvent.click(screen.getAllByRole("button", { name: /^Clone$/i })[0]);
    await waitFor(() => expect(analyticsApi.cloneReport).toHaveBeenCalled());

    fireEvent.click(screen.getAllByRole("button", { name: /Send Now/i })[0]);
    await waitFor(() => expect(analyticsApi.runReportSchedule).toHaveBeenCalled());
  });

  it("executes Natural-Language BI queries and renders Prometheus/Grafana observability tools", async () => {
    render(
      <AnalyticsSuiteView
        complaints={[]}
        currentUser={{ role: "Administrator" }}
        accessToken="tok"
        demoMode={false}
        onToast={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: /Natural-Language BI/i }));
    fireEvent.click(screen.getByRole("button", { name: /Run Query/i }));

    await waitFor(() => {
      expect(analyticsApi.runNlQuery).toHaveBeenCalled();
      expect(screen.getByText(/metric 'count' grouped by 'status'/i)).toBeTruthy();
      expect(screen.getByText("category=Hostel")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("tab", { name: /Compliance & Prometheus/i }));
    await waitFor(() => {
      expect(screen.getByText(/cms_complaints_total 12/)).toBeTruthy();
      expect(screen.getByRole("button", { name: /Download Grafana Dashboard JSON/i })).toBeTruthy();
    });
  });
});
