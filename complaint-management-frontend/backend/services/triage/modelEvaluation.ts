import type { IComplaint } from "../../models";
import { classifyComplaint } from "../../utils/nlpEngine";
import { computeIncidentClusters } from "./incidentClustering";
import { extractSlaFeatures, fitLogisticRegression, predictSlaBreach } from "./slaPredictor";

export interface BinaryMetrics {
  precision: number;
  recall: number;
  f1Score: number;
  accuracy: number;
  brierScore: number;
  confusionMatrix: {
    tp: number;
    fp: number;
    tn: number;
    fn: number;
  };
  sampleSize: number;
  modelSource: "historical_fit" | "calibrated_prior";
}

export interface CategoryClassMetric {
  category: string;
  support: number;
  precision: number;
  recall: number;
  f1Score: number;
}

export interface TriageModelEvaluationReport {
  evaluatedAt: string;
  totalHistoricalTickets: number;
  slaBreachModel: BinaryMetrics;
  categoryClassifier: {
    accuracy: number;
    macroPrecision: number;
    macroRecall: number;
    macroF1: number;
    sampleSize: number;
    perCategory: CategoryClassMetric[];
  };
  incidentClustering: {
    clustersDetected: number;
    clusteredTicketCount: number;
    avgIntraClusterSimilarity: number;
    deduplicationRatio: number;
  };
}

function safeDiv(num: number, den: number): number {
  return den > 0 ? Number((num / den).toFixed(3)) : 0;
}

function inferActualSlaBreach(ticket: Partial<IComplaint>, nowMs: number): 0 | 1 {
  if (ticket.is_overdue || ticket.status === "Escalated") return 1;
  if (ticket.status === "Resolved" && ticket.resolution_date && ticket.sla_due_at) {
    const resMs = Date.parse(ticket.resolution_date);
    const dueMs = Date.parse(ticket.sla_due_at);
    if (!Number.isNaN(resMs) && !Number.isNaN(dueMs)) {
      return resMs > dueMs ? 1 : 0;
    }
  }
  if (ticket.sla_due_at) {
    const dueMs = Date.parse(ticket.sla_due_at);
    if (!Number.isNaN(dueMs) && nowMs > dueMs && ticket.status !== "Resolved") {
      return 1;
    }
  }
  return 0;
}

export function evaluateTriageModels(
  complaints: Array<Partial<IComplaint>>,
  options: { nowMs?: number; horizonHours?: number; threshold?: number } = {}
): TriageModelEvaluationReport {
  const nowMs = options.nowMs ?? Date.now();
  const horizonHours = options.horizonHours ?? 12;
  const threshold = options.threshold ?? 0.5;

  // 1. SLA Breach Logistic Regression Evaluation
  const labeledSamples = complaints.map((c) => {
    const label = inferActualSlaBreach(c, nowMs);
    // Evaluate open-like snapshot (without short-circuiting status === Resolved)
    const snapshot: Partial<IComplaint> = {
      ...c,
      status: c.status === "Resolved" ? "In Progress" : c.status,
    };
    const { features } = extractSlaFeatures(snapshot, { nowMs, horizonHours });
    return { ticket: snapshot, features, label };
  });

  // Fit on first 70% if >= 16 samples, else use calibrated prior
  const splitIdx = Math.floor(labeledSamples.length * 0.7);
  const trainSet = labeledSamples.length >= 16 ? labeledSamples.slice(0, splitIdx) : [];
  const evalSet = labeledSamples.length >= 16 ? labeledSamples.slice(splitIdx) : labeledSamples;
  const model = fitLogisticRegression(trainSet.map((s) => ({ features: s.features, label: s.label })));

  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let brierSum = 0;

  for (const item of evalSet) {
    const pred = predictSlaBreach(item.ticket, { nowMs, horizonHours, model });
    const predictedLabel: 0 | 1 = pred.breachProbability >= threshold ? 1 : 0;
    brierSum += (pred.breachProbability - item.label) ** 2;
    if (predictedLabel === 1 && item.label === 1) tp += 1;
    else if (predictedLabel === 1 && item.label === 0) fp += 1;
    else if (predictedLabel === 0 && item.label === 0) tn += 1;
    else fn += 1;
  }

  const slaPrecision = safeDiv(tp, tp + fp);
  const slaRecall = safeDiv(tp, tp + fn);
  const slaF1 = safeDiv(2 * slaPrecision * slaRecall, slaPrecision + slaRecall);
  const slaAccuracy = safeDiv(tp + tn, evalSet.length);
  const brierScore = evalSet.length > 0 ? Number((brierSum / evalSet.length).toFixed(4)) : 0;

  // 2. Category Classifier Evaluation (Precision / Recall / F1 per category)
  const categories = Array.from(
    new Set(complaints.map((c) => String(c.category || "Other")).filter(Boolean))
  );
  const catStats = new Map<string, { tp: number; fp: number; fn: number; support: number }>();
  for (const cat of categories) {
    catStats.set(cat, { tp: 0, fp: 0, fn: 0, support: 0 });
  }

  let catCorrect = 0;
  for (const c of complaints) {
    const actual = String(c.category || "Other");
    const predicted = classifyComplaint(String(c.description || ""), String(c.location || "")).suggestedCategory;
    const actualRec = catStats.get(actual) || { tp: 0, fp: 0, fn: 0, support: 0 };
    actualRec.support += 1;
    if (predicted === actual) {
      actualRec.tp += 1;
      catCorrect += 1;
    } else {
      actualRec.fn += 1;
      const predRec = catStats.get(predicted) || { tp: 0, fp: 0, fn: 0, support: 0 };
      predRec.fp += 1;
      catStats.set(predicted, predRec);
    }
    catStats.set(actual, actualRec);
  }

  const perCategory: CategoryClassMetric[] = Array.from(catStats.entries())
    .filter(([, s]) => s.support > 0)
    .map(([category, s]) => {
      const precision = safeDiv(s.tp, s.tp + s.fp);
      const recall = safeDiv(s.tp, s.tp + s.fn);
      const f1Score = safeDiv(2 * precision * recall, precision + recall);
      return { category, support: s.support, precision, recall, f1Score };
    });

  const macroPrecision =
    perCategory.length > 0
      ? Number((perCategory.reduce((acc, r) => acc + r.precision, 0) / perCategory.length).toFixed(3))
      : 0;
  const macroRecall =
    perCategory.length > 0
      ? Number((perCategory.reduce((acc, r) => acc + r.recall, 0) / perCategory.length).toFixed(3))
      : 0;
  const macroF1 =
    perCategory.length > 0
      ? Number((perCategory.reduce((acc, r) => acc + r.f1Score, 0) / perCategory.length).toFixed(3))
      : 0;

  // 3. Embedding Incident Clustering Evaluation
  const clusters = computeIncidentClusters(
    complaints.map((c) => ({
      complaint_id: String(c.complaint_id || ""),
      category: String(c.category || "Other"),
      campus_zone: c.campus_zone,
      location: c.location,
      description: String(c.description || ""),
      status: String(c.status || "Pending"),
      priority_score: c.priority_score,
      upvote_count: c.upvote_count,
      is_confidential: c.is_confidential,
      is_archived: c.is_archived,
    })),
    { includeResolved: true }
  );

  const clusteredTicketCount = clusters.reduce((acc, c) => acc + c.member_ticket_ids.length, 0);
  const avgIntraClusterSimilarity =
    clusters.length > 0
      ? Number(
          (clusters.reduce((acc, c) => acc + c.avg_similarity, 0) / clusters.length).toFixed(3)
        )
      : 0;
  const deduplicationRatio =
    clusteredTicketCount > 0
      ? Number(((clusteredTicketCount - clusters.length) / clusteredTicketCount).toFixed(3))
      : 0;

  return {
    evaluatedAt: new Date(nowMs).toISOString(),
    totalHistoricalTickets: complaints.length,
    slaBreachModel: {
      precision: slaPrecision,
      recall: slaRecall,
      f1Score: slaF1,
      accuracy: slaAccuracy,
      brierScore,
      confusionMatrix: { tp, fp, tn, fn },
      sampleSize: evalSet.length,
      modelSource: model.source,
    },
    categoryClassifier: {
      accuracy: safeDiv(catCorrect, complaints.length),
      macroPrecision,
      macroRecall,
      macroF1,
      sampleSize: complaints.length,
      perCategory,
    },
    incidentClustering: {
      clustersDetected: clusters.length,
      clusteredTicketCount,
      avgIntraClusterSimilarity,
      deduplicationRatio,
    },
  };
}
