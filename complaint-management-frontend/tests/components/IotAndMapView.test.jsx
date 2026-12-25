import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CampusMapView } from "../../src/components/CampusMapView.jsx";
import { IotFacilityHubView } from "../../src/components/IotFacilityHubView.jsx";
import { iotAssetApi } from "../../src/services/apiClient.js";

describe("IotFacilityHubView & Upgraded CampusMapView (IoT, PM, Spare Parts, Lifecycle & Indoor Floor Plans)", () => {
  beforeEach(() => {
    vi.spyOn(iotAssetApi, "listDevices").mockResolvedValue({
      devices: [
        {
          deviceId: "SENS-WTR-B01",
          name: "Block B Tank Level",
          sensorType: "water_level",
          unit: "%",
          campusZone: "Hostel Block B",
          roomCode: "HB-204",
          status: "Alert",
          lastValue: 11,
          mapCoords: { x: 110, y: 90 },
        },
      ],
    });
    vi.spyOn(iotAssetApi, "registerDevice").mockResolvedValue({
      device: { deviceId: "SENS-CUSTOM-9999" },
      deviceApiKey: "cms-iot-onetime-key",
    });
    vi.spyOn(iotAssetApi, "listRules").mockResolvedValue({
      rules: [
        { ruleId: "IOT-RULE-01", name: "Low Water Tank", sensorType: "water_level", operator: "lt", threshold: 15, severity: "High", enabled: true },
      ],
    });
    vi.spyOn(iotAssetApi, "listWorkOrders").mockResolvedValue({
      workOrders: [
        { workOrderId: "PM-101", assetCode: "AST-WIFI-204", assetName: "Cisco Switch", triggerType: "service_interval", dueDate: "2026-12-30", status: "Scheduled", assignedTechnician: "Suresh" },
      ],
    });
    vi.spyOn(iotAssetApi, "generateDueWorkOrders").mockResolvedValue({ createdCount: 1 });
    vi.spyOn(iotAssetApi, "completeWorkOrder").mockResolvedValue({ workOrder: { workOrderId: "PM-101", status: "Completed" } });
    vi.spyOn(iotAssetApi, "listSpareParts").mockResolvedValue({
      parts: [{ sku: "SKU-VALVE-02", name: "Water Valve", unitCost: 890, stockQty: 2, reorderLevel: 5 }],
      lowStockAlerts: [{ sku: "SKU-VALVE-02", name: "Water Valve", stockQty: 2, reorderLevel: 5 }],
    });
    vi.spyOn(iotAssetApi, "consumeSparePart").mockResolvedValue({ cost: 890, reorderTriggered: true });
    vi.spyOn(iotAssetApi, "getAssetLifecycle").mockResolvedValue({
      totals: { assetCount: 1, totalPurchaseValue: 100000, totalCurrentBookValue: 20000, totalRepairSpend: 72000, totalTco: 172000, replaceCount: 1 },
      assets: [
        {
          assetCode: "AST-OLD-1",
          name: "Legacy Projector",
          currentBookValue: 20000,
          cumulativeRepairCost: 72000,
          repairToPurchaseRatioPct: 72,
          totalCostOfOwnership: 172000,
          recommendation: "Replace Immediately",
          rationale: "Repair spend exceeds book value.",
        },
      ],
    });
    vi.spyOn(iotAssetApi, "listFloorPlans").mockResolvedValue({
      floorPlans: [
        {
          planId: "FP-BLOCK-B-F2",
          building: "Hostel Block B",
          floorLabel: "Floor 2",
          campusZone: "Hostel Block B",
          format: "svg",
          rooms: [{ roomCode: "HB-204", label: "Room HB-204", category: "Hostel", x: 30, y: 30, w: 160, h: 100 }],
        },
      ],
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("operates IoT sensors, PM work order completion proof, spare parts reorder alerts, and Asset Lifecycle TCO", async () => {
    render(
      <IotFacilityHubView
        currentUser={{ role: "Administrator", email: "admin@campus.edu" }}
        accessToken="tok"
        demoMode={false}
        onToast={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByText("Block B Tank Level")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Register Sensor/i }));
    await waitFor(() => expect(screen.getByText("cms-iot-onetime-key")).toBeTruthy());

    // PM tab
    fireEvent.click(screen.getByRole("tab", { name: /Preventive Maintenance/i }));
    await waitFor(() => expect(screen.getByText("PM-101")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Generate Due Work Orders/i }));
    await waitFor(() => expect(iotAssetApi.generateDueWorkOrders).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /Complete with Proof/i }));
    await waitFor(() => expect(iotAssetApi.completeWorkOrder).toHaveBeenCalled());

    // Spare parts tab
    fireEvent.click(screen.getByRole("tab", { name: /Spare Parts Inventory/i }));
    await waitFor(() => expect(screen.getByText(/Low-Stock Reorder Alerts/i)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Consume Part/i }));
    await waitFor(() => expect(iotAssetApi.consumeSparePart).toHaveBeenCalled());

    // Asset Lifecycle tab
    fireEvent.click(screen.getByRole("tab", { name: /Asset Lifecycle & TCO/i }));
    await waitFor(() => expect(screen.getAllByText("Replace Immediately").length).toBeGreaterThanOrEqual(1));
  });

  it("switches CampusMapView to Indoor Floor Plans, clicks room HB-204, and triggers QR Report Here", async () => {
    const onReportAtRoom = vi.fn();
    render(
      <CampusMapView
        complaints={[{ complaint_id: "C001", campus_zone: "Hostel Block B", location: "HB-204", status: "Pending", priority: "High", description: "Geyser issue" }]}
        currentUser={{ role: "Administrator" }}
        accessToken="tok"
        demoMode={false}
        onViewDetails={vi.fn()}
        onReportAtRoom={onReportAtRoom}
        onToast={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByText(/Live IoT Sensors/i)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Indoor Floor Plans/i }));
    await waitFor(() => expect(screen.getByText("HB-204")).toBeTruthy());

    fireEvent.click(screen.getByText("HB-204").closest("g"));
    await waitFor(() => expect(screen.getByRole("button", { name: /QR Scan: Report Here/i })).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /QR Scan: Report Here/i }));
    expect(onReportAtRoom).toHaveBeenCalledWith({
      location: "Hostel Block B · Room HB-204",
      category: "Hostel",
      campus_zone: "Hostel Block B",
    });
  });
});
