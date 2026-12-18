import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TriageHubView } from "../../src/components/TriageHubView.jsx";
import { DEMO_COMPLAINTS } from "../../src/constants/complaints.js";
import { triageApi } from "../../src/services/apiClient.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TriageHubView (Clusters, Smart Auto-Assign, At-Risk SLA, Rules & Evaluation)", () => {
  it("renders At-Risk SLA queue, runs Smart Auto-Assign with Why Assigned explanation, and runs Dynamic Priority Re-Score", async () => {
    const user = userEvent.setup();
    const onToast = vi.fn();

    render(
      <TriageHubView
        complaints={DEMO_COMPLAINTS}
        currentUser={{ name: "Adithya M", role: "Administrator" }}
        demoMode={true}
        accessToken=""
        onOpenTicket={vi.fn()}
        onRefreshComplaints={vi.fn()}
        onToast={onToast}
      />
    );

    expect(screen.getByText(/At-Risk SLA Queue & Smart Auto-Assignment/i)).toBeInTheDocument();

    // Change prediction horizon
    await user.selectOptions(screen.getByLabelText("SLA prediction horizon"), "24");

    // Click Smart Auto-Assign on first at-risk item
    const assignButtons = screen.getAllByRole("button", { name: "Smart Auto-Assign" });
    await user.click(assignButtons[0]);
    expect(await screen.findByText(/Why Assigned/i)).toBeInTheDocument();
    expect(screen.getByText(/Skill Match:/i)).toBeInTheDocument();

    // Click Dynamic Re-Score All
    await user.click(screen.getByRole("button", { name: "Dynamic Re-Score All" }));
    expect(await screen.findByText(/Dynamic Priority Re-Scoring Complete/i)).toBeInTheDocument();
  });

  it("runs Incident Clustering, propagates cluster status, simulates & saves IF-THEN Triage Rules, and displays Model Evaluation", async () => {
    const user = userEvent.setup();
    const onToast = vi.fn();

    vi.spyOn(triageApi, "getAtRisk").mockResolvedValue({ totalOpen: 2, atRiskCount: 1, queue: [] });
    vi.spyOn(triageApi, "getClusters").mockResolvedValue([]);
    vi.spyOn(triageApi, "getRules").mockResolvedValue([]);
    vi.spyOn(triageApi, "evaluateModels").mockResolvedValue({
      evaluatedAt: "2026-12-18T12:00:00.000Z",
      totalHistoricalTickets: 12,
      slaBreachModel: {
        precision: 0.88,
        recall: 0.85,
        f1Score: 0.865,
        accuracy: 0.9,
        brierScore: 0.09,
        confusionMatrix: { tp: 7, fp: 1, tn: 3, fn: 1 },
        sampleSize: 12,
        modelSource: "calibrated_prior",
      },
      categoryClassifier: {
        accuracy: 0.91,
        macroPrecision: 0.9,
        macroRecall: 0.89,
        macroF1: 0.895,
        sampleSize: 12,
        perCategory: [],
      },
      incidentClustering: {
        clustersDetected: 2,
        clusteredTicketCount: 6,
        avgIntraClusterSimilarity: 0.81,
        deduplicationRatio: 0.667,
      },
    });
    vi.spyOn(triageApi, "runClusters").mockResolvedValue({
      clustersCount: 1,
      clusters: [
        {
          cluster_id: "INC-001",
          title: "Hostel Incident (Hostel Block B · 3 tickets)",
          category: "Hostel",
          campus_zone: "Hostel Block B",
          master_ticket_id: "C001",
          member_ticket_ids: ["C001", "C008", "C009"],
          avg_similarity: 0.84,
          status: "Open",
        },
      ],
    });
    vi.spyOn(triageApi, "propagateCluster").mockResolvedValue({
      updatedCount: 3,
      cluster: {
        cluster_id: "INC-001",
        title: "Hostel Incident (Hostel Block B · 3 tickets)",
        category: "Hostel",
        campus_zone: "Hostel Block B",
        master_ticket_id: "C001",
        member_ticket_ids: ["C001", "C008", "C009"],
        avg_similarity: 0.84,
        status: "Resolved",
      },
    });
    vi.spyOn(triageApi, "simulateRule").mockResolvedValue({
      ruleName: "Water Burst Rule",
      totalEvaluated: 12,
      matchedCount: 4,
      matchRatePercent: 33.3,
      matchedTickets: [
        {
          complaint_id: "C001",
          category: "Hostel",
          currentPriority: "High",
          descriptionPreview: "Hot water geyser leaking",
        },
      ],
    });
    vi.spyOn(triageApi, "createRule").mockResolvedValue({
      rule_id: "RULE-NEW1",
      name: "Water Burst Rule",
      enabled: true,
      matchMode: "ALL",
      conditions: [{ field: "category", operator: "equals", value: "Hostel" }],
      actions: { setPriority: "High" },
    });

    render(
      <TriageHubView
        complaints={DEMO_COMPLAINTS}
        currentUser={{ name: "Adithya M", role: "Administrator" }}
        demoMode={false}
        accessToken="admin-jwt"
        onOpenTicket={vi.fn()}
        onRefreshComplaints={vi.fn()}
        onToast={onToast}
      />
    );

    // 1. Incident Clusters tab
    await user.click(screen.getByRole("tab", { name: "Incident Clusters" }));
    await user.click(screen.getByRole("button", { name: "Run Embedding Clustering" }));
    expect(await screen.findByText(/INC-001/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Propagate .*Resolved.* to 3 Tickets/i }));
    await waitFor(() => {
      expect(onToast).toHaveBeenCalledWith(
        expect.stringContaining('Propagated "Resolved" across 3 ticket(s)'),
        "success"
      );
    });

    // 2. Triage Rules tab (No-Code Builder + Historical Test Simulation + Save)
    await user.click(screen.getByRole("tab", { name: "Triage Rules" }));
    await user.type(screen.getByPlaceholderText(/Hostel Water Burst Fast-Track/i), "Water Burst Rule");
    await user.click(screen.getByRole("button", { name: "Test Simulate Against History" }));
    expect(await screen.findByText(/Simulation Result \(Water Burst Rule\): 4 \/ 12/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save Triage Rule" }));
    expect(await screen.findByText(/RULE-NEW1 · Water Burst Rule/i)).toBeInTheDocument();

    // 3. Model Evaluation tab
    await user.click(screen.getByRole("tab", { name: "Model Evaluation" }));
    expect(await screen.findByText(/SLA Breach Predictor/i)).toBeInTheDocument();
    expect(screen.getByText(/88.0%/i)).toBeInTheDocument();
    expect(screen.getByText(/Confusion Matrix/i)).toBeInTheDocument();
  });
});
