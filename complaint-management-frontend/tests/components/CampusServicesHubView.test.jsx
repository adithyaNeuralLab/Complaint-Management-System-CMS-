import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CampusServicesHubView } from "../../src/components/CampusServicesHubView.jsx";
import { campusServicesApi } from "../../src/services/apiClient.js";

describe("CampusServicesHubView (Cross-Module Search, Hostel, Mess, Transport, Lost & Found AI & Statutory Cells)", () => {
  beforeEach(() => {
    vi.spyOn(campusServicesApi, "search").mockResolvedValue({
      query: "Backpack",
      total: 1,
      results: [
        { module: "Lost & Found", id: "LF-001", title: "[Lost] Navy Blue Laptop Backpack", subtitle: "Central Library", status: "Open" },
      ],
    });
    vi.spyOn(campusServicesApi, "listRooms").mockResolvedValue({
      rooms: [
        { roomCode: "HB-204", block: "Hostel Block B", capacity: 2, occupiedCount: 2, status: "Occupied", wardenName: "Dr. Meenakshi Iyer" },
      ],
    });
    vi.spyOn(campusServicesApi, "listRoomChanges").mockResolvedValue({ requests: [] });
    vi.spyOn(campusServicesApi, "listVisitors").mockResolvedValue({ visitors: [] });
    vi.spyOn(campusServicesApi, "listLeavePasses").mockResolvedValue({
      passes: [
        { passId: "PASS-01", studentName: "Aarav Sharma", passType: "Night-Out", destination: "Home", parentEmail: "parent@campus.edu", status: "Pending" },
      ],
    });
    vi.spyOn(campusServicesApi, "logRoomMaintenance").mockResolvedValue({
      complaint: { complaint_id: "C501" },
    });
    vi.spyOn(campusServicesApi, "reviewLeavePass").mockResolvedValue({
      pass: { passId: "PASS-01", status: "Approved" },
    });
    vi.spyOn(campusServicesApi, "listMessMenu").mockResolvedValue({
      menu: [{ menuKey: "m1", vendorName: "Annapurna South Mess", dayOfWeek: "Mon", mealType: "Breakfast", items: ["Idli", "Vada"], caloriesEstimate: 540 }],
    });
    vi.spyOn(campusServicesApi, "getMessTrends").mockResolvedValue({
      vendors: [{ vendorName: "Annapurna South Mess", avgTaste: 4.5, avgHygiene: 4.9, latestInspectionScorePct: 80, latestInspectionStatus: "Pass", linkedCanteenComplaints: 1 }],
    });
    vi.spyOn(campusServicesApi, "listMessInspections").mockResolvedValue({ inspections: [] });
    vi.spyOn(campusServicesApi, "listBusRoutes").mockResolvedValue({
      routes: [{ routeCode: "R-01", name: "Majestic Express", vehicleNumber: "KA-01-F-4412", driverName: "Ramesh", stops: ["Majestic", "Campus"], status: "On Time", currentDelayMinutes: 0 }],
    });
    vi.spyOn(campusServicesApi, "reportBusDelay").mockResolvedValue({ route: { routeCode: "R-01", status: "Delayed" } });
    vi.spyOn(campusServicesApi, "listLostFound").mockResolvedValue({
      items: [{ itemId: "LF-001", type: "Lost", title: "Navy Blue Backpack", description: "Blue bag", category: "Bag", location: "Library", status: "Open" }],
    });
    vi.spyOn(campusServicesApi, "getLostFoundMatches").mockResolvedValue({
      matches: [{ item: { itemId: "LF-002", title: "Found Blue Laptop Bag" }, confidencePct: 88, matchedFeatures: ["color:blue"] }],
    });
    vi.spyOn(campusServicesApi, "listStatutoryCases").mockResolvedValue({
      cases: [{ caseId: "STAT-01", cellType: "Anti-Ragging", status: "Filed", mandatoryDeadlines: { finalActionDueAt: "2027-01-07T00:00:00Z" }, evidenceVault: [] }],
    });
    vi.spyOn(campusServicesApi, "getStatutoryComplianceReport").mockResolvedValue({
      totals: { totalCases: 1, overallTimelineCompliancePct: 100 },
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("runs cross-module search, logs Hostel maintenance, approves Leave Pass, and navigates all 5 service modules", async () => {
    render(
      <CampusServicesHubView
        currentUser={{ role: "Super Administrator", email: "superadmin@campus.edu" }}
        accessToken="tok"
        demoMode={false}
        onToast={vi.fn()}
      />
    );

    // Hostel loaded
    await waitFor(() => expect(screen.getByText("HB-204")).toBeTruthy());

    // Cross-module search
    fireEvent.change(screen.getByLabelText(/Search across Hostel/i), { target: { value: "Backpack" } });
    fireEvent.click(screen.getByRole("button", { name: /Search All Modules/i }));
    await waitFor(() => expect(screen.getByText(/\[Lost\] Navy Blue Laptop Backpack/)).toBeTruthy());

    // Hostel room maintenance + pass approval
    fireEvent.click(screen.getByRole("button", { name: /Log Maintenance/i }));
    await waitFor(() => expect(campusServicesApi.logRoomMaintenance).toHaveBeenCalledWith("tok", "HB-204", expect.any(Object)));

    fireEvent.click(screen.getByRole("button", { name: /Approve Pass/i }));
    await waitFor(() => expect(campusServicesApi.reviewLeavePass).toHaveBeenCalledWith("tok", "PASS-01", "Approved"));

    // Mess tab
    fireEvent.click(screen.getByRole("tab", { name: /Mess & Hygiene/i }));
    await waitFor(() => expect(screen.getAllByText("Annapurna South Mess").length).toBeGreaterThanOrEqual(1));

    // Transport tab
    fireEvent.click(screen.getByRole("tab", { name: /Transport & Shuttles/i }));
    await waitFor(() => expect(screen.getByText(/Majestic Express/)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Broadcast Live Delay/i }));
    await waitFor(() => expect(campusServicesApi.reportBusDelay).toHaveBeenCalled());

    // Lost & Found tab + AI Matches
    fireEvent.click(screen.getByRole("tab", { name: /Lost & Found AI/i }));
    await waitFor(() => expect(screen.getByText("Navy Blue Backpack")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /AI Matches/i }));
    await waitFor(() => expect(screen.getByText(/Found Blue Laptop Bag/)).toBeTruthy());

    // Anti-Ragging / ICC / SC-ST tab + Periodic Compliance Report
    fireEvent.click(screen.getByRole("tab", { name: /Anti-Ragging \/ ICC \/ SC-ST/i }));
    await waitFor(() => expect(screen.getByText("STAT-01")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Periodic Compliance Report/i }));
    await waitFor(() => expect(screen.getByText(/Timeline Compliance: 100%/i)).toBeTruthy());
  });
});
