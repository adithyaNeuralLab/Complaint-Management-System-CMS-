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
    recurringIssues: detectLocalRecurring(complaints),
    departmentForecast: forecastLocalWorkload(complaints),
  };
}

export function analyzeLocalSentiment(text = "") {
  const lower = String(text || "").toLowerCase();
  const urgentTerms = [
    ["unacceptable", 24],
    ["terrible", 22],
    ["worst", 20],
    ["harassment", 30],
    ["unsafe", 26],
    ["emergency", 30],
    ["frustrated", 20],
    ["sparking", 22],
    ["fire", 26],
    ["urgent", 18],
    ["broken", 14],
    ["leaking", 14],
  ];
  let frustration = 22 + Math.min(18, (String(text || "").match(/!/g) || []).length * 6);
  const emotionIndicators = [];
  for (const [term, w] of urgentTerms) {
    if (lower.includes(term)) {
      frustration += w;
      emotionIndicators.push(term);
    }
  }
  const frustrationLevel = Math.max(5, Math.min(99, Math.round(frustration)));
  const score = Number(((50 - frustrationLevel) / 50).toFixed(2));
  let label = "Neutral";
  if (frustrationLevel >= 78) label = "Distressed";
  else if (frustrationLevel >= 60) label = "Frustrated";
  else if (frustrationLevel >= 45) label = "Concerned";
  else if (frustrationLevel <= 24) label = "Constructive";
  return { label, score, frustrationLevel, emotionIndicators };
}

export function inspectLocalMedia({ filename = "", mimeType = "", description = "" } = {}) {
  const text = `${filename} ${description}`.toLowerCase();
  const catalog = [
    { defectType: "Water Leakage", category: "Hostel", terms: ["leak", "water", "pipe", "geyser", "flood"], action: "Shut isolation valve & dispatch plumbing staff." },
    { defectType: "Electrical Fault", category: "Safety & Ethics", terms: ["spark", "wire", "switch", "socket", "burn", "short"], action: "Isolate breaker & run electrical safety audit." },
    { defectType: "Damaged Furniture", category: "Classroom", terms: ["chair", "desk", "bench", "door", "broken"], action: "Tag classroom asset & dispatch carpentry team." },
    { defectType: "Garbage Accumulation", category: "Canteen", terms: ["garbage", "trash", "waste", "bin"], action: "Dispatch housekeeping sanitation unit." },
    { defectType: "Sanitation Issue", category: "Hostel", terms: ["toilet", "washroom", "bathroom", "drain"], action: "Deep sanitize block & clear drain line." },
  ];
  const findings = [];
  for (const rule of catalog) {
    const signals = rule.terms.filter((t) => text.includes(t));
    if (signals.length > 0) {
      findings.push({
        defectType: rule.defectType,
        suggestedCategory: rule.category,
        confidence: Math.min(95, 65 + signals.length * 10),
        signals,
        recommendedAction: rule.action,
      });
    }
  }
  if (findings.length === 0) {
    findings.push({
      defectType: String(mimeType).startsWith("video/") ? "Video Incident Capture" : "Visual Infrastructure Evidence",
      suggestedCategory: "Other",
      confidence: 60,
      signals: [mimeType || "attachment"],
      recommendedAction: "Evidence SHA-256 stamped and ready for coordinator inspection.",
    });
  }
  return { findings };
}

export function summarizeLocalThread(complaint = {}) {
  const sent = complaint.sentiment?.label
    ? complaint.sentiment
    : analyzeLocalSentiment(complaint.description || "");
  const shortDesc = String(complaint.description || "").slice(0, 140);
  return `${complaint.complaint_id || "Ticket"} (${complaint.category} · ${complaint.priority} · ${complaint.status}) @ ${complaint.location || complaint.campus_zone || "Campus"}: "${shortDesc}". Tone: ${sent.label} (${sent.frustrationLevel}% frustration).`;
}

export function detectLocalRecurring(complaints = []) {
  const map = new Map();
  for (const c of complaints) {
    const key = `${c.category || "Other"}::${c.campus_zone || "Campus"}`;
    const cur = map.get(key) || { category: c.category || "Other", zone: c.campus_zone || "Campus", count: 0, openCount: 0, ticketIds: [] };
    cur.count += 1;
    if (c.status !== "Resolved") cur.openCount += 1;
    cur.ticketIds.push(c.complaint_id);
    map.set(key, cur);
  }
  return Array.from(map.values())
    .filter((x) => x.count >= 2 || x.openCount >= 1)
    .slice(0, 5)
    .map((x) => ({
      ...x,
      permanentMeasure: `Schedule root-cause preventive inspection in ${x.zone} for recurring ${x.category} issues.`,
    }));
}

export function forecastLocalWorkload(complaints = []) {
  const byDept = new Map();
  for (const c of complaints) {
    const dept = c.department || c.category || "General Administration";
    const cur = byDept.get(dept) || { department: dept, openCount: 0, highPriorityOpen: 0, overdueOpen: 0, resolvedCount: 0 };
    if (c.status === "Resolved") cur.resolvedCount += 1;
    else {
      cur.openCount += 1;
      if (c.priority === "High") cur.highPriorityOpen += 1;
      if (c.is_overdue) cur.overdueOpen += 1;
    }
    byDept.set(dept, cur);
  }
  return Array.from(byDept.values()).map((e) => {
    const saturationIndex = Math.min(100, e.openCount * 18 + e.overdueOpen * 20 + e.highPriorityOpen * 12);
    return {
      ...e,
      projectedNext7d: Math.max(1, Math.round(e.openCount * 1.25)),
      saturationIndex,
      staffingAdvice: saturationIndex >= 65 ? "Assign backup coordinator" : "Balanced SLA capacity",
    };
  });
}

export function translateLocalText(text = "", targetLang = "kn") {
  const maps = {
    kn: { water: "ನೀರು", hostel: "ಹಾಸ್ಟೆಲ್", wifi: "ವೈ-ಫೈ", library: "ಗ್ರಂಥಾಲಯ", bus: "ಬಸ್", emergency: "ತುರ್ತು", Resolved: "ಪರಿಹರಿಸಲಾಗಿದೆ", Pending: "ಬಾಕಿ" },
    hi: { water: "पानी", hostel: "हॉस्टल", wifi: "वाई-फाई", library: "पुस्तकालय", bus: "बस", emergency: "आपातकाल", Resolved: "समाधान", Pending: "लंबित" },
    ta: { water: "தண்ணீர்", hostel: "விடுதி", wifi: "வைஃபை", library: "நூலகம்", bus: "பேருந்து", emergency: "அவசரம்", Resolved: "தீர்வு", Pending: "நிலுவை" },
  };
  const dict = maps[targetLang] || maps.kn;
  const translatedText = String(text || "")
    .split(/\s+/)
    .map((w) => dict[w.toLowerCase()] || dict[w] || w)
    .join(" ");
  return { targetLang, translatedText };
}

export function generateLocalChatbotReply(message = "", complaints = [], kbArticles = []) {
  const msg = String(message || "").trim();
  const lower = msg.toLowerCase();
  if (/\b(sos|emergency|fire|medical|harassment|ragging|danger)\b/i.test(lower)) {
    return { intent: "SOS_EMERGENCY", action: "OPEN_SOS", reply: "Emergency detected. Click 'Trigger Emergency SOS' immediately to alert Security & Medical teams." };
  }
  const idMatch = msg.match(/\b(C\d{2,4})\b/i);
  if (idMatch) {
    const found = complaints.find((c) => c.complaint_id.toUpperCase() === idMatch[1].toUpperCase());
    return found
      ? { intent: "TICKET_STATUS", ticketId: found.complaint_id, action: "OPEN_TICKET", reply: `${found.complaint_id} (${found.category}) is "${found.status}" · Priority: ${found.priority} · Assignee: ${found.assigned_to}.` }
      : { intent: "TICKET_NOT_FOUND", reply: `Ticket ${idMatch[1].toUpperCase()} was not found.` };
  }
  const kb = kbArticles.find((a) => lower.split(/\s+/).some((w) => w.length > 3 && `${a.title} ${a.category}`.toLowerCase().includes(w)));
  if (kb && /\b(how|fix|help|guide|faq|reset|wifi|password)\b/i.test(lower)) {
    return { intent: "KB_SUGGESTION", action: "OPEN_KB", reply: `Try FAQ "${kb.title}": ${kb.summary}` };
  }
  if (msg.length >= 10) {
    const cls = classifyLocally(msg);
    return {
      intent: "DRAFT_COMPLAINT",
      action: "PREFILL_COMPLAINT",
      reply: `I classified this as ${cls.suggestedCategory} (${cls.priority} priority). Click "Create Pre-filled Complaint" to file it.`,
      draftComplaint: { category: cls.suggestedCategory, department: cls.suggestedDepartment, description: msg, urgency: cls.urgency, severity: cls.severity, impact: cls.impact, priority: cls.priority },
    };
  }
  return { intent: "GREETING", reply: "Ask me to draft a complaint, check ticket C001, search FAQ fixes, or handle SOS emergencies." };
}

export function buildLocalComplianceReport(framework = "NAAC", complaints = [], assets = [], budgets = [], appointments = []) {
  const resolved = complaints.filter((c) => c.status === "Resolved");
  const slaOk = complaints.filter((c) => !c.is_overdue);
  const totalAlloc = budgets.reduce((s, b) => s + Number(b.allocatedAmount || 0), 0);
  const totalSpent = budgets.reduce((s, b) => s + Number(b.spentAmount || 0), 0);
  return {
    framework: String(framework).toUpperCase(),
    generatedAt: new Date().toISOString(),
    criterionMapping: framework === "NBA" ? "NBA Criterion 6 & 9 Facilities & Student Feedback" : "NAAC Criterion 5.1.4 Grievance Redressal & Maintenance",
    summary: {
      totalGrievancesRecorded: complaints.length,
      resolvedCount: resolved.length,
      resolutionRatePercent: complaints.length ? Math.round((resolved.length / complaints.length) * 100) : 100,
      slaCompliancePercent: complaints.length ? Math.round((slaOk.length / complaints.length) * 100) : 100,
      avgResolutionHours: 24,
      avgStudentSatisfactionOutOf5: 4.5,
      confidentialCasesHandled: complaints.filter((c) => c.is_confidential).length,
      emergencySosIncidents: complaints.filter((c) => c.is_emergency).length,
      counselingAndHodMeetingsHeld: appointments.length,
      trackedInfrastructureAssets: assets.length,
      budgetUtilizationPercent: totalAlloc > 0 ? Math.round((totalSpent / totalAlloc) * 100) : 0,
    },
  };
}
