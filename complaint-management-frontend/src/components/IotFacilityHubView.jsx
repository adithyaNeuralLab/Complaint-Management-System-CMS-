import { useCallback, useEffect, useState } from "react";
import { iotAssetApi } from "../services/apiClient.js";

export function IotFacilityHubView({
  currentUser,
  accessToken,
  demoMode,
  onToast,
  t = (_k, fb) => fb,
}) {
  const [subTab, setSubTab] = useState("sensors");
  const [devices, setDevices] = useState([]);
  const [rules, setRules] = useState([]);
  const [workOrders, setWorkOrders] = useState([]);
  const [parts, setParts] = useState([]);
  const [lowStockAlerts, setLowStockAlerts] = useState([]);
  const [lifecycle, setLifecycle] = useState(null);

  const [newDeviceKeyBanner, setNewDeviceKeyBanner] = useState("");
  const [consumeForm, setConsumeForm] = useState({ sku: "SKU-COIL-01", quantity: 1, ticketOrWorkOrderId: "C001" });
  const [completeProof, setCompleteProof] = useState({ photoUrl: "/uploads/pm-proof.jpg", signatureText: "Verified Technician" });

  const canManage =
    demoMode ||
    ["Department Coordinator", "Warden", "HOD", "Administrator", "Super Administrator"].includes(
      currentUser?.role
    );

  const loadSensors = useCallback(async () => {
    if (demoMode) {
      setDevices([
        { deviceId: "SENS-WTR-B01", name: "Block B Water Tank", sensorType: "water_level", unit: "%", campusZone: "Hostel Block B", status: "Online", lastValue: 68 },
        { deviceId: "SENS-TMP-SRV01", name: "Server Room Temp", sensorType: "temperature", unit: "°C", campusZone: "IT & Network Center", status: "Online", lastValue: 22.4 },
      ]);
      setRules([
        { ruleId: "IOT-RULE-01", name: "Low Water Tank (< 15%)", sensorType: "water_level", operator: "lt", threshold: 15, severity: "High", enabled: true },
      ]);
      return;
    }
    try {
      const [dRes, rRes] = await Promise.all([
        iotAssetApi.listDevices(),
        iotAssetApi.listRules(),
      ]);
      setDevices(dRes.devices || []);
      setRules(rRes.rules || []);
    } catch {
      // ignore
    }
  }, [demoMode]);

  const loadWorkOrders = useCallback(async () => {
    if (demoMode) {
      setWorkOrders([
        { workOrderId: "PM-DEMO-01", assetCode: "AST-WIFI-204", assetName: "Cisco Catalyst 9200", triggerType: "service_interval", dueDate: "2026-12-30", status: "Scheduled", assignedTechnician: "Suresh Babu", checklist: [{ item: "Verify firmware", done: false }] },
      ]);
      return;
    }
    try {
      const data = await iotAssetApi.listWorkOrders();
      setWorkOrders(data.workOrders || []);
    } catch {
      // ignore
    }
  }, [demoMode]);

  const loadParts = useCallback(async () => {
    if (demoMode) {
      setParts([
        { sku: "SKU-COIL-01", name: "Geyser Heating Coil", category: "Plumbing", unitCost: 1250, stockQty: 8, reorderLevel: 4 },
        { sku: "SKU-VALVE-02", name: "Pressure Relief Valve", category: "Plumbing", unitCost: 890, stockQty: 2, reorderLevel: 5 },
      ]);
      setLowStockAlerts([{ sku: "SKU-VALVE-02", name: "Pressure Relief Valve", stockQty: 2, reorderLevel: 5 }]);
      return;
    }
    try {
      const data = await iotAssetApi.listSpareParts();
      setParts(data.parts || []);
      setLowStockAlerts(data.lowStockAlerts || []);
    } catch {
      // ignore
    }
  }, [demoMode]);

  const loadLifecycle = useCallback(async () => {
    if (demoMode) {
      setLifecycle({
        totals: { assetCount: 2, totalPurchaseValue: 170000, totalCurrentBookValue: 112000, totalRepairSpend: 38000, totalTco: 208000, replaceCount: 1 },
        assets: [
          { assetCode: "AST-WIFI-204", name: "Cisco Catalyst 9200", purchaseCost: 85000, currentBookValue: 52000, cumulativeRepairCost: 54000, totalCostOfOwnership: 139000, repairToPurchaseRatioPct: 64, recommendation: "Replace Immediately", rationale: "Repair ratio exceeds 60% threshold." },
        ],
      });
      return;
    }
    try {
      const data = await iotAssetApi.getAssetLifecycle();
      setLifecycle(data);
    } catch {
      // ignore
    }
  }, [demoMode]);

  useEffect(() => {
    if (subTab === "sensors") loadSensors();
    if (subTab === "pm") loadWorkOrders();
    if (subTab === "parts") loadParts();
    if (subTab === "lifecycle") loadLifecycle();
  }, [subTab, loadSensors, loadWorkOrders, loadParts, loadLifecycle]);

  const handleGenerateDueWorkOrders = async () => {
    if (demoMode || !accessToken) {
      onToast?.("Generated preventive maintenance work orders for due assets (Demo).");
      return;
    }
    try {
      const res = await iotAssetApi.generateDueWorkOrders(accessToken);
      await loadWorkOrders();
      onToast?.(`Generated ${res.createdCount} preventive maintenance work order(s).`);
    } catch (err) {
      onToast?.(err.message || "Failed to generate work orders", "error");
    }
  };

  const handleCompleteWorkOrder = async (workOrderId) => {
    if (demoMode || !accessToken) {
      setWorkOrders((prev) =>
        prev.map((w) => (w.workOrderId === workOrderId ? { ...w, status: "Completed" } : w))
      );
      onToast?.(`Completed work order ${workOrderId} with photo + signature proof (Demo).`);
      return;
    }
    try {
      await iotAssetApi.completeWorkOrder(accessToken, workOrderId, {
        photoUrl: completeProof.photoUrl,
        signatureText: completeProof.signatureText,
      });
      await loadWorkOrders();
      onToast?.(`Completed work order ${workOrderId} with verified photo & SHA-256 signature.`);
    } catch (err) {
      onToast?.(err.message || "Completion failed", "error");
    }
  };

  const handleConsumePart = async (e) => {
    e.preventDefault();
    if (demoMode || !accessToken) {
      onToast?.(`Consumed ${consumeForm.quantity}x ${consumeForm.sku} on ${consumeForm.ticketOrWorkOrderId} (Demo).`);
      return;
    }
    try {
      const res = await iotAssetApi.consumeSparePart(accessToken, consumeForm.sku, {
        quantity: Number(consumeForm.quantity),
        ticketOrWorkOrderId: consumeForm.ticketOrWorkOrderId,
      });
      await loadParts();
      onToast?.(
        `Consumed ${consumeForm.quantity}x ${consumeForm.sku} (Cost: ₹${res.cost})${res.reorderTriggered ? " — REORDER ALERT TRIGGERED!" : ""}.`
      );
    } catch (err) {
      onToast?.(err.message || "Failed to consume spare part", "error");
    }
  };

  const handleRegisterDemoSensor = async () => {
    if (demoMode || !accessToken) {
      setNewDeviceKeyBanner("cms-iot-demo-key-preview");
      return;
    }
    try {
      const res = await iotAssetApi.registerDevice(accessToken, {
        deviceId: `SENS-CUSTOM-${Date.now().toString().slice(-4)}`,
        name: "Campus Corridor Temperature Sensor",
        sensorType: "temperature",
        unit: "°C",
        campusZone: "Academic Block A",
        building: "Academic Block A",
        roomCode: "AA-105",
      });
      setNewDeviceKeyBanner(res.deviceApiKey);
      await loadSensors();
      onToast?.(`Registered sensor ${res.device.deviceId}. Save its API key.`);
    } catch (err) {
      onToast?.(err.message || "Failed to register sensor", "error");
    }
  };

  return (
    <section className="campus-services-wrap" aria-label="IoT Sensors, Preventive Maintenance & Asset Lifecycle">
      <div className="analytics-subtabs" role="tablist" aria-label="IoT and Asset Ops sections">
        {[
          ["sensors", t("iot.sensorsTab", "IoT Sensors & Rules")],
          ["pm", t("iot.pmTab", "Preventive Maintenance")],
          ["parts", t("iot.partsTab", "Spare Parts Inventory")],
          ["lifecycle", t("iot.lifecycleTab", "Asset Lifecycle & TCO")],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={subTab === key}
            className={`btn btn-sm ${subTab === key ? "btn-primary" : "btn-ghost"}`}
            onClick={() => setSubTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. IOT SENSORS & ANOMALY RULES */}
      {subTab === "sensors" && (
        <div className="analytics-section">
          <article className="panel-card">
            <div className="analytics-toolbar">
              <h3>Live Campus IoT Sensors ({devices.length})</h3>
              {canManage && (
                <button type="button" className="btn btn-sm btn-primary" onClick={handleRegisterDemoSensor}>
                  Register Sensor &amp; Issue API Key
                </button>
              )}
            </div>
            {newDeviceKeyBanner && (
              <div className="integrity-banner is-valid" style={{ marginTop: "0.5rem" }}>
                One-time Device API Key: <code>{newDeviceKeyBanner}</code>
              </div>
            )}
            <div className="table-scroll" style={{ marginTop: "0.65rem" }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Device ID</th>
                    <th>Name</th>
                    <th>Type</th>
                    <th>Zone / Room</th>
                    <th>Last Reading</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.map((d) => (
                    <tr key={d.deviceId}>
                      <td><code>{d.deviceId}</code></td>
                      <td><strong>{d.name}</strong></td>
                      <td>{d.sensorType}</td>
                      <td>{d.campusZone} · {d.roomCode}</td>
                      <td><strong>{d.lastValue ?? "—"} {d.unit}</strong></td>
                      <td><span className="badge-recognition">{d.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>

          <article className="panel-card">
            <h3>Threshold &amp; Z-Score Anomaly Auto-Ticketing Rules ({rules.length})</h3>
            <div className="saved-reports-list">
              {rules.map((r) => (
                <div key={r.ruleId} className="saved-report-item">
                  <div>
                    <strong>{r.name}</strong> · <code>{r.sensorType}</code> ({r.operator} {r.threshold}) ·{" "}
                    <span className="badge-recognition">{r.severity}</span>
                  </div>
                  <span className="muted-caption">{r.enabled ? "Active (Auto-Deduplicated)" : "Paused"}</span>
                </div>
              ))}
            </div>
          </article>
        </div>
      )}

      {/* 2. PREVENTIVE MAINTENANCE WORK ORDERS */}
      {subTab === "pm" && (
        <article className="panel-card">
          <div className="analytics-toolbar">
            <h3>Preventive Maintenance Scheduler ({workOrders.length})</h3>
            {canManage && (
              <button type="button" className="btn btn-sm btn-primary" onClick={handleGenerateDueWorkOrders}>
                Generate Due Work Orders
              </button>
            )}
          </div>
          <div className="form-row-2" style={{ margin: "0.65rem 0" }}>
            <label>
              Completion Photo URL
              <input
                type="text"
                value={completeProof.photoUrl}
                onChange={(e) => setCompleteProof((p) => ({ ...p, photoUrl: e.target.value }))}
              />
            </label>
            <label>
              Technician Digital Signature
              <input
                type="text"
                value={completeProof.signatureText}
                onChange={(e) => setCompleteProof((p) => ({ ...p, signatureText: e.target.value }))}
              />
            </label>
          </div>
          <div className="saved-reports-list">
            {workOrders.map((wo) => (
              <div key={wo.workOrderId} className="saved-report-item">
                <div>
                  <strong>{wo.workOrderId}</strong> · {wo.assetName} ({wo.assetCode}) ·{" "}
                  <span className="badge-recognition">{wo.status}</span>
                  <div className="muted-caption">
                    Due: {wo.dueDate} · Tech: {wo.assignedTechnician} · Trigger: {wo.triggerType}
                  </div>
                </div>
                {canManage && wo.status !== "Completed" && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => handleCompleteWorkOrder(wo.workOrderId)}
                  >
                    Complete with Proof
                  </button>
                )}
              </div>
            ))}
          </div>
        </article>
      )}

      {/* 3. SPARE PARTS INVENTORY */}
      {subTab === "parts" && (
        <div className="analytics-section">
          {lowStockAlerts.length > 0 && (
            <div className="statutory-banner">
              <strong>Low-Stock Reorder Alerts ({lowStockAlerts.length}):</strong>{" "}
              {lowStockAlerts.map((p) => `${p.name} (${p.sku}: ${p.stockQty} left)`).join(", ")}
            </div>
          )}

          <div className="analytics-chart-grid">
            <article className="panel-card">
              <h3>Spare Parts Inventory ({parts.length} SKUs)</h3>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Part</th>
                      <th>Unit Cost</th>
                      <th>Stock / Reorder</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parts.map((p) => (
                      <tr key={p.sku}>
                        <td><code>{p.sku}</code></td>
                        <td><strong>{p.name}</strong></td>
                        <td>₹{p.unitCost}</td>
                        <td>
                          <strong>{p.stockQty}</strong> / {p.reorderLevel}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            {canManage && (
              <article className="panel-card">
                <h3>Log Part Usage &amp; Cost Per Ticket</h3>
                <form className="report-builder-form" onSubmit={handleConsumePart}>
                  <label>
                    Part SKU
                    <input
                      type="text"
                      required
                      value={consumeForm.sku}
                      onChange={(e) => setConsumeForm((p) => ({ ...p, sku: e.target.value }))}
                    />
                  </label>
                  <div className="form-row-2">
                    <label>
                      Quantity
                      <input
                        type="number"
                        min={1}
                        value={consumeForm.quantity}
                        onChange={(e) => setConsumeForm((p) => ({ ...p, quantity: Number(e.target.value) }))}
                      />
                    </label>
                    <label>
                      Ticket / Work Order ID
                      <input
                        type="text"
                        required
                        value={consumeForm.ticketOrWorkOrderId}
                        onChange={(e) =>
                          setConsumeForm((p) => ({ ...p, ticketOrWorkOrderId: e.target.value }))
                        }
                      />
                    </label>
                  </div>
                  <button type="submit" className="btn btn-sm btn-primary">
                    Consume Part &amp; Charge Ticket
                  </button>
                </form>
              </article>
            )}
          </div>
        </div>
      )}

      {/* 4. ASSET LIFECYCLE, DEPRECIATION, TCO & REPLACE VS REPAIR */}
      {subTab === "lifecycle" && lifecycle && (
        <div className="analytics-section">
          <div className="analytics-kpi-grid">
            <div className="analytics-kpi-card">
              <span className="kpi-label">Total Purchase Value</span>
              <strong className="kpi-value">₹{lifecycle.totals.totalPurchaseValue.toLocaleString()}</strong>
            </div>
            <div className="analytics-kpi-card">
              <span className="kpi-label">Current Book Value</span>
              <strong className="kpi-value">₹{lifecycle.totals.totalCurrentBookValue.toLocaleString()}</strong>
            </div>
            <div className="analytics-kpi-card">
              <span className="kpi-label">Total Cost of Ownership</span>
              <strong className="kpi-value">₹{lifecycle.totals.totalTco.toLocaleString()}</strong>
            </div>
            <div className="analytics-kpi-card">
              <span className="kpi-label">Replace Immediately</span>
              <strong className="kpi-value kpi-danger">{lifecycle.totals.replaceCount}</strong>
            </div>
          </div>

          <article className="panel-card">
            <h3>Asset Depreciation, TCO &amp; Replace-vs-Repair Recommendations</h3>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Asset</th>
                    <th>Book Value</th>
                    <th>Repair Spend</th>
                    <th>TCO</th>
                    <th>Recommendation</th>
                    <th>Rationale</th>
                  </tr>
                </thead>
                <tbody>
                  {(lifecycle.assets || []).map((a) => (
                    <tr key={a.assetCode}>
                      <td><strong>{a.name}</strong> (<code>{a.assetCode}</code>)</td>
                      <td>₹{a.currentBookValue.toLocaleString()}</td>
                      <td>₹{a.cumulativeRepairCost.toLocaleString()} ({a.repairToPurchaseRatioPct}%)</td>
                      <td><strong>₹{a.totalCostOfOwnership.toLocaleString()}</strong></td>
                      <td><span className="badge-recognition">{a.recommendation}</span></td>
                      <td>{a.rationale}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </div>
      )}
    </section>
  );
}
