import {
  CATEGORY_ASSIGNMENTS,
  CATEGORY_DEPARTMENTS,
} from "../constants/catalog.js";

export function getAssignedPerson(category) {
  return CATEGORY_ASSIGNMENTS[category] || "College Administration";
}

export function getDepartmentForCategory(category) {
  return CATEGORY_DEPARTMENTS[category] || "General Administration";
}

export function getNextComplaintId(complaints) {
  const largestId = complaints.reduce((max, complaint) => {
    const match = String(complaint.complaint_id || "").match(/^C(\d+)$/i);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `C${String(largestId + 1).padStart(3, "0")}`;
}

export function computePriorityMatrix(urgency = 3, severity = 3, impact = 3) {
  const u = Math.min(5, Math.max(1, Number(urgency) || 3));
  const s = Math.min(5, Math.max(1, Number(severity) || 3));
  const im = Math.min(5, Math.max(1, Number(impact) || 3));
  const score = u * s * im;
  let priority = "Medium";
  if (score >= 45 || (u >= 4 && s >= 4)) {
    priority = "High";
  } else if (score <= 18 && u <= 2 && s <= 3) {
    priority = "Low";
  }
  return { urgency: u, severity: s, impact: im, priority_score: score, priority };
}

export function getSlaStatusInfo(complaint) {
  if (!complaint) return { label: "—", overdue: false, hoursLeft: null };
  if (complaint.status === "Resolved") {
    return { label: "Met / Closed", overdue: false, hoursLeft: 0 };
  }
  if (!complaint.sla_due_at) {
    return {
      label: `${complaint.sla_hours || 72}h SLA`,
      overdue: Boolean(complaint.is_overdue),
      hoursLeft: null,
    };
  }
  const dueMs = Date.parse(complaint.sla_due_at);
  if (Number.isNaN(dueMs)) {
    return { label: "72h SLA", overdue: false, hoursLeft: null };
  }
  const diffHours = Math.round((dueMs - Date.now()) / 3600000);
  if (diffHours < 0) {
    return {
      label: `Overdue ${Math.abs(diffHours)}h`,
      overdue: true,
      hoursLeft: diffHours,
    };
  }
  return {
    label: `${diffHours}h left`,
    overdue: false,
    hoursLeft: diffHours,
  };
}

export function sortComplaintList(list, key = "complaint_id", direction = "ascending") {
  const factor = direction === "descending" ? -1 : 1;
  const collator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base",
  });
  const priorityRank = { High: 3, Medium: 2, Low: 1 };
  const statusRank = { Pending: 1, "In Progress": 2, Escalated: 3, Resolved: 4 };

  return [...list].sort((a, b) => {
    if (key === "priority") {
      return factor * ((priorityRank[a.priority] || 0) - (priorityRank[b.priority] || 0));
    }
    if (key === "status") {
      return factor * ((statusRank[a.status] || 0) - (statusRank[b.status] || 0));
    }
    if (key === "priority_score") {
      return factor * ((a.priority_score || 0) - (b.priority_score || 0));
    }
    return factor * collator.compare(String(a[key] || ""), String(b[key] || ""));
  });
}

const LOCAL_RULES = {
  Hostel: ["hostel", "geyser", "hot water", "room", "bathroom", "washroom", "leak", "plumbing", "fan"],
  Transport: ["bus", "shuttle", "transport", "route", "driver", "late", "parking"],
  Library: ["library", "book", "journal", "reading", "study desk", "quiet", "borrow"],
  Canteen: ["canteen", "food", "cafeteria", "dispenser", "ro water", "drinking water", "hygiene"],
  Classroom: ["classroom", "projector", "hdmi", "lectern", "bench", "lab", "microphone", "ac"],
  "IT & Wi-Fi": ["wifi", "wi-fi", "internet", "network", "portal", "dhcp", "disconnect", "server"],
  Administration: ["fee", "scholarship", "certificate", "transcript", "id card", "exam", "bonafide"],
  "Safety & Ethics": ["harassment", "ragging", "safety", "sparking", "fire", "short circuit", "security", "cctv"],
};

export function classifyLocally(description, location = "") {
  const text = `${description || ""} ${location || ""}`.toLowerCase();
  let bestCategory = "Other";
  let bestCount = 0;
  let keywords = [];

  for (const [cat, terms] of Object.entries(LOCAL_RULES)) {
    const hits = terms.filter((t) => text.includes(t));
    if (hits.length > bestCount) {
      bestCount = hits.length;
      bestCategory = cat;
      keywords = hits;
    }
  }

  const urgentWords = ["sparking", "fire", "harassment", "ragging", "outage", "emergency", "unsafe", "broken"];
  const isUrgent = urgentWords.some((w) => text.includes(w));
  const urgency = isUrgent ? 5 : bestCount > 0 ? 3 : 2;
  const severity = isUrgent ? 4 : 3;
  const impact = text.includes("all") || text.includes("floor") ? 4 : 3;
  const matrix = computePriorityMatrix(urgency, severity, impact);

  return {
    suggestedCategory: bestCategory,
    suggestedDepartment: getDepartmentForCategory(bestCategory),
    suggestedAssignee: getAssignedPerson(bestCategory),
    confidence: bestCount > 0 ? Math.min(95, 65 + bestCount * 10) : 42,
    keywords,
    ...matrix,
  };
}

export function findLocalDuplicates(description, complaints) {
  const words = new Set(
    String(description || "")
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 3)
  );
  if (words.size < 2) return [];
  return complaints
    .map((c) => {
      const targetWords = new Set(
        `${c.description || ""} ${c.location || ""}`
          .toLowerCase()
          .split(/\W+/)
          .filter((w) => w.length > 3)
      );
      let common = 0;
      for (const w of words) if (targetWords.has(w)) common += 1;
      const union = words.size + targetWords.size - common;
      const similarity = union > 0 ? Math.round((common / union) * 100) : 0;
      return {
        complaint_id: c.complaint_id,
        category: c.category,
        status: c.status,
        location: c.location,
        description: c.description,
        upvote_count: c.upvote_count || 1,
        similarity,
      };
    })
    .filter((m) => m.similarity >= 22)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 3);
}

export function computeLocalPredictions(complaints) {
  const map = new Map();
  const zoneMap = new Map();
  for (const c of complaints) {
    const cat = c.category || "Other";
    const entry = map.get(cat) || { category: cat, open: 0, high: 0, escalated: 0, total: 0, zones: new Map() };
    entry.total += 1;
    if (c.status !== "Resolved") entry.open += 1;
    if (c.priority === "High") entry.high += 1;
    if (c.status === "Escalated") entry.escalated += 1;
    const z = c.campus_zone || c.location || "Campus-wide";
    entry.zones.set(z, (entry.zones.get(z) || 0) + 1);
    map.set(cat, entry);

    const zEntry = zoneMap.get(z) || { zone: z, total: 0, open: 0, high: 0 };
    zEntry.total += 1;
    if (c.status !== "Resolved") zEntry.open += 1;
    if (c.priority === "High") zEntry.high += 1;
    zoneMap.set(z, zEntry);
  }

  const predictions = Array.from(map.values())
    .map((e) => {
      const riskScore = Math.min(96, e.open * 16 + e.high * 14 + e.escalated * 18);
      const hotspotZone = Array.from(e.zones.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || "Campus";
      return {
        category: e.category,
        riskScore,
        riskLevel: riskScore >= 65 ? "Critical Risk" : riskScore >= 38 ? "Rising Trend" : "Stable",
        forecastWindow: "Next 7–14 days",
        openTickets: e.open,
        recentVolume: e.total,
        escalatedCount: e.escalated,
        hotspotZone,
        recurringSignals: [e.category.toLowerCase(), "recurring"],
        recommendation: `Inspect ${hotspotZone} and allocate preventive maintenance for ${e.category}.`,
      };
    })
    .sort((a, b) => b.riskScore - a.riskScore);

  return {
    generatedAt: new Date().toISOString(),
    overallRiskLevel: (predictions[0]?.riskScore || 0) >= 65 ? "High" : "Moderate",
    predictions,
    zoneHotspots: Array.from(zoneMap.values()).sort((a, b) => b.open - a.open),
  };
}
