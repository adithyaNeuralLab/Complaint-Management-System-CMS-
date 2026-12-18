import type { IComplaint, IUser } from "../../models";

export interface LogisticModelWeights {
  bias: number;
  weights: number[];
  trainedSamples: number;
  source: "historical_fit" | "calibrated_prior";
}

export interface SlaBreachPrediction {
  complaint_id: string;
  category: string;
  status: string;
  priority: string;
  assigned_to: string;
  sla_due_at: string;
  hoursToDue: number;
  breachProbability: number;
  riskTier: "Critical" | "High" | "Medium" | "Low";
  willBreachWithinHorizon: boolean;
  horizonHours: number;
  topRiskFactors: string[];
  modelSource: "historical_fit" | "calibrated_prior";
}

// Feature order (7 features, all normalized roughly in [0, 1.5]):
// 0: urgencyOfTimeRemaining (1 = overdue or <=0h left; decays smoothly over horizon)
// 1: priorityWeight (High=1, Medium=0.55, Low=0.2)
// 2: assigneeLoadRatio (openLoad / maxCapacity, clamped 0..1.5)
// 3: sentimentFrustration (0..1)
// 4: reopenNorm (min(1, reopen_count / 3))
// 5: upvoteNorm (min(1, upvote_count / 10))
// 6: statusStallRisk (Pending=0.85, Escalated=0.95, In Progress=0.35)
const PRIOR_WEIGHTS: LogisticModelWeights = {
  bias: -2.45,
  weights: [3.2, 0.95, 1.15, 0.65, 0.9, 0.45, 0.75],
  trainedSamples: 0,
  source: "calibrated_prior",
};

export function sigmoid(z: number): number {
  const clamped = Math.max(-20, Math.min(20, z));
  return 1 / (1 + Math.exp(-clamped));
}

export function extractSlaFeatures(
  complaint: Partial<IComplaint>,
  options: {
    nowMs?: number;
    horizonHours?: number;
    assigneeLoadRatio?: number;
  } = {}
): { features: number[]; hoursToDue: number; riskDrivers: string[] } {
  const nowMs = options.nowMs ?? Date.now();
  const horizonHours = Math.max(1, options.horizonHours ?? 12);
  const slaHours = Math.max(1, Number(complaint.sla_hours) || 72);

  let hoursToDue = slaHours;
  if (complaint.sla_due_at) {
    const dueMs = Date.parse(complaint.sla_due_at);
    if (!Number.isNaN(dueMs)) {
      hoursToDue = (dueMs - nowMs) / 3_600_000;
    }
  } else if (complaint.date_submitted) {
    const subMs = Date.parse(complaint.date_submitted);
    if (!Number.isNaN(subMs)) {
      hoursToDue = (subMs + slaHours * 3_600_000 - nowMs) / 3_600_000;
    }
  }

  // Time pressure: >= 1.0 when already overdue, ~0.75 at horizon boundary, near 0 with lots of buffer
  const timePressure =
    hoursToDue <= 0
      ? 1.2
      : hoursToDue <= horizonHours
        ? 0.65 + 0.35 * (1 - hoursToDue / horizonHours)
        : Math.max(0, 0.65 * Math.exp(-(hoursToDue - horizonHours) / Math.max(12, slaHours * 0.5)));

  const priorityWeight =
    complaint.priority === "High" ? 1.0 : complaint.priority === "Low" ? 0.2 : 0.55;
  const assigneeLoadRatio = Math.max(0, Math.min(1.5, options.assigneeLoadRatio ?? 0.4));
  const frustration = Math.max(
    0,
    Math.min(1, Number(complaint.sentiment?.frustrationLevel ?? 30) / 100)
  );
  const reopenNorm = Math.min(1, Math.max(0, Number(complaint.reopen_count || 0)) / 3);
  const upvoteNorm = Math.min(1, Math.max(0, Number(complaint.upvote_count || 1)) / 10);
  const statusStallRisk =
    complaint.status === "Escalated"
      ? 0.95
      : complaint.status === "Pending"
        ? 0.85
        : complaint.status === "Resolved"
          ? 0.0
          : 0.35;

  const riskDrivers: string[] = [];
  if (hoursToDue <= 0) {
    riskDrivers.push(`Already overdue by ${Math.abs(Math.round(hoursToDue))}h`);
  } else if (hoursToDue <= horizonHours) {
    riskDrivers.push(`Only ${Math.max(1, Math.round(hoursToDue))}h left before SLA breach`);
  }
  if (complaint.status === "Pending" || complaint.status === "Escalated") {
    riskDrivers.push(`Ticket status is ${complaint.status}`);
  }
  if (assigneeLoadRatio >= 0.7) {
    riskDrivers.push(`Assignee workload at ${Math.round(assigneeLoadRatio * 100)}% capacity`);
  }
  if (frustration >= 0.65) {
    riskDrivers.push(`High reporter frustration (${Math.round(frustration * 100)}%)`);
  }
  if ((complaint.reopen_count || 0) > 0) {
    riskDrivers.push(`Reopened ${complaint.reopen_count} time(s)`);
  }
  if ((complaint.upvote_count || 1) >= 4) {
    riskDrivers.push(`${complaint.upvote_count} students affected (high duplicate surge)`);
  }

  return {
    features: [
      Number(timePressure.toFixed(4)),
      priorityWeight,
      Number(assigneeLoadRatio.toFixed(4)),
      Number(frustration.toFixed(4)),
      Number(reopenNorm.toFixed(4)),
      Number(upvoteNorm.toFixed(4)),
      statusStallRisk,
    ],
    hoursToDue: Number(hoursToDue.toFixed(1)),
    riskDrivers: riskDrivers.length > 0 ? riskDrivers : ["Within standard SLA operating window"],
  };
}

export function fitLogisticRegression(
  samples: Array<{ features: number[]; label: 0 | 1 }>,
  options: { epochs?: number; learningRate?: number; l2?: number } = {}
): LogisticModelWeights {
  if (samples.length < 12) {
    return { ...PRIOR_WEIGHTS };
  }
  const positives = samples.filter((s) => s.label === 1).length;
  const negatives = samples.length - positives;
  if (positives === 0 || negatives === 0) {
    return { ...PRIOR_WEIGHTS };
  }

  const epochs = options.epochs ?? 120;
  const lr = options.learningRate ?? 0.25;
  const l2 = options.l2 ?? 0.01;
  const dim = PRIOR_WEIGHTS.weights.length;

  let bias = PRIOR_WEIGHTS.bias;
  const weights = [...PRIOR_WEIGHTS.weights];

  for (let epoch = 0; epoch < epochs; epoch += 1) {
    let gradBias = 0;
    const gradW: number[] = Array.from({ length: dim }, () => 0);

    for (const sample of samples) {
      let z = bias;
      for (let j = 0; j < dim; j += 1) {
        z += weights[j] * (sample.features[j] || 0);
      }
      const pred = sigmoid(z);
      const err = pred - sample.label;
      gradBias += err;
      for (let j = 0; j < dim; j += 1) {
        gradW[j] += err * (sample.features[j] || 0);
      }
    }

    const n = samples.length;
    bias -= lr * (gradBias / n);
    for (let j = 0; j < dim; j += 1) {
      weights[j] -= lr * (gradW[j] / n + l2 * weights[j]);
    }
  }

  return {
    bias: Number(bias.toFixed(4)),
    weights: weights.map((w) => Number(w.toFixed(4))),
    trainedSamples: samples.length,
    source: "historical_fit",
  };
}

export function predictSlaBreach(
  complaint: Partial<IComplaint>,
  options: {
    nowMs?: number;
    horizonHours?: number;
    assigneeLoadRatio?: number;
    model?: LogisticModelWeights;
  } = {}
): SlaBreachPrediction {
  const model = options.model || PRIOR_WEIGHTS;
  const horizonHours = Math.max(1, options.horizonHours ?? 12);

  if (complaint.status === "Resolved") {
    return {
      complaint_id: String(complaint.complaint_id || ""),
      category: String(complaint.category || "Other"),
      status: "Resolved",
      priority: String(complaint.priority || "Medium"),
      assigned_to: String(complaint.assigned_to || ""),
      sla_due_at: String(complaint.sla_due_at || ""),
      hoursToDue: 0,
      breachProbability: 0,
      riskTier: "Low",
      willBreachWithinHorizon: false,
      horizonHours,
      topRiskFactors: ["Ticket already resolved"],
      modelSource: model.source,
    };
  }

  const { features, hoursToDue, riskDrivers } = extractSlaFeatures(complaint, options);
  let z = model.bias;
  for (let i = 0; i < model.weights.length; i += 1) {
    z += model.weights[i] * (features[i] || 0);
  }
  const rawProb = sigmoid(z);
  const prob = hoursToDue <= 0 ? Math.max(0.88, rawProb) : rawProb;
  const roundedProb = Number(prob.toFixed(3));

  const riskTier: SlaBreachPrediction["riskTier"] =
    roundedProb >= 0.78
      ? "Critical"
      : roundedProb >= 0.55
        ? "High"
        : roundedProb >= 0.32
          ? "Medium"
          : "Low";

  return {
    complaint_id: String(complaint.complaint_id || ""),
    category: String(complaint.category || "Other"),
    status: String(complaint.status || "Pending"),
    priority: String(complaint.priority || "Medium"),
    assigned_to: String(complaint.assigned_to || ""),
    sla_due_at: String(complaint.sla_due_at || ""),
    hoursToDue,
    breachProbability: roundedProb,
    riskTier,
    willBreachWithinHorizon: roundedProb >= 0.5 || hoursToDue <= horizonHours,
    horizonHours,
    topRiskFactors: riskDrivers.slice(0, 3),
    modelSource: model.source,
  };
}

export function buildAtRiskQueue(params: {
  complaints: Array<Partial<IComplaint>>;
  users?: Array<Partial<IUser>>;
  horizonHours?: number;
  minProbability?: number;
  nowMs?: number;
}): {
  horizonHours: number;
  totalOpen: number;
  atRiskCount: number;
  queue: SlaBreachPrediction[];
} {
  const horizonHours = Math.max(1, params.horizonHours ?? 12);
  const minProbability = Math.max(0, Math.min(1, params.minProbability ?? 0.45));
  const open = params.complaints.filter((c) => c.status !== "Resolved" && !c.is_archived);

  // Build assignee load ratio lookup
  const capacityMap = new Map<string, number>();
  for (const u of params.users || []) {
    if (u.name) capacityMap.set(u.name.toLowerCase(), Math.max(1, Number(u.maxCapacity) || 10));
  }
  const loadMap = new Map<string, number>();
  for (const c of open) {
    const key = String(c.assigned_to || "").toLowerCase();
    if (key) loadMap.set(key, (loadMap.get(key) || 0) + 1);
  }

  const predictions = open.map((c) => {
    const key = String(c.assigned_to || "").toLowerCase();
    const openLoad = loadMap.get(key) || 1;
    const cap = capacityMap.get(key) || 10;
    return predictSlaBreach(c, {
      nowMs: params.nowMs,
      horizonHours,
      assigneeLoadRatio: openLoad / cap,
    });
  });

  const queue = predictions
    .filter((p) => p.breachProbability >= minProbability || p.hoursToDue <= horizonHours)
    .toSorted((a, b) => b.breachProbability - a.breachProbability);

  return {
    horizonHours,
    totalOpen: open.length,
    atRiskCount: queue.length,
    queue,
  };
}
