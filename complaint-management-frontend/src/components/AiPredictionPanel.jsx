import { useMemo } from "react";
import { computeLocalPredictions } from "../constants/complaints.js";
import { IconAlert, IconSparkles } from "./Icons.jsx";

export function AiPredictionPanel({ complaints, serverPredictions, onFilterCategory }) {
  const report = useMemo(() => {
    if (serverPredictions && serverPredictions.predictions?.length > 0) {
      return serverPredictions;
    }
    return computeLocalPredictions(complaints);
  }, [complaints, serverPredictions]);

  return (
    <section aria-label="AI campus issue predictions" className="ai-panel">
      <div className="ai-hero-banner">
        <div className="ai-hero-left">
          <div className="brand-icon"><IconSparkles size={22} /></div>
          <div>
            <h3>AI-Powered Campus Issue Prediction Engine</h3>
            <p className="cell-sub">
              Analyzes historical complaint velocity, escalation density, SLA breaches, and campus zone clustering to flag emerging infrastructure, hostel, transport, classroom, and Wi-Fi risks.
            </p>
          </div>
        </div>
        <div className={`risk-gauge-pill risk-${(report.overallRiskLevel || "Low").toLowerCase()}`}>
          Campus Risk: <strong>{report.overallRiskLevel}</strong>
        </div>
      </div>

      <div className="ai-predictions-grid">
        {report.predictions.map((pred) => {
          const riskSlug = pred.riskLevel.toLowerCase().replace(/\s+/g, "-");
          return (
            <article key={pred.category} className={`ai-pred-card risk-card-${riskSlug}`}>
              <div className="kanban-card-top">
                <h4 className="ai-pred-title">{pred.category}</h4>
                <span className={`badge badge-risk-${riskSlug}`}>
                  {pred.riskLevel === "Critical Risk" && <IconAlert size={12} />}
                  <span>{pred.riskLevel} · {pred.riskScore}%</span>
                </span>
              </div>

              <div className="progress-track">
                <div
                  className={`progress-fill fill-risk-${riskSlug}`}
                  style={{ width: `${pred.riskScore}%` }}
                />
              </div>

              <div className="ai-pred-stats">
                <span><strong>Hotspot:</strong> {pred.hotspotZone}</span>
                <span><strong>Open:</strong> {pred.openTickets}</span>
                <span><strong>Escalated:</strong> {pred.escalatedCount}</span>
                <span><strong>Window:</strong> {pred.forecastWindow}</span>
              </div>

              {pred.recurringSignals?.length > 0 && (
                <div className="attachments-chip-row">
                  {pred.recurringSignals.map((sig) => (
                    <span key={sig} className="meta-chip">#{sig}</span>
                  ))}
                </div>
              )}

              <p className="ai-recommendation">
                <strong>Preventive Action:</strong> {pred.recommendation}
              </p>

              <button
                type="button"
                className="btn btn-xs btn-secondary"
                onClick={() => onFilterCategory(pred.category)}
              >
                Inspect {pred.category} Tickets
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
