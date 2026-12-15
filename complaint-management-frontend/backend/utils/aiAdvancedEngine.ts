export type SentimentLabel =
  | "Distressed"
  | "Frustrated"
  | "Concerned"
  | "Neutral"
  | "Constructive";

export interface SentimentResult {
  label: SentimentLabel;
  score: number;
  frustrationLevel: number;
  emotionIndicators: string[];
}

export interface MediaInspectInput {
  filename?: string;
  mimeType?: string;
  visualHints?: string;
  description?: string;
}

export interface MediaFinding {
  defectType: string;
  suggestedCategory: string;
  recommendedPriority: "High" | "Medium" | "Low";
  confidence: number;
  signals: string[];
  recommendedAction: string;
}

export interface MediaInspectionResult {
  analyzedAt: string;
  mediaKind: "Video" | "Image";
  findings: MediaFinding[];
}

export interface ComplaintSummaryInput {
  complaint_id?: string;
  category?: string;
  department?: string;
  priority?: string;
  status?: string;
  location?: string;
  campus_zone?: string;
  description?: string;
  is_overdue?: boolean;
  is_archived?: boolean;
  sla_hours?: number;
  reopen_count?: number;
  assigned_to?: string;
  sentiment?: {
    label?: string;
    score?: number;
    frustrationLevel?: number;
    emotionIndicators?: string[];
  } | null;
  comments?: Array<{ author?: string; message?: string }>;
}

export interface RecurringIssue {
  category: string;
  zone: string;
  count: number;
  openCount: number;
  reopenedCount: number;
  ticketIds: string[];
  permanentMeasure: string;
}

export interface DepartmentWorkloadForecast {
  department: string;
  openCount: number;
  highPriorityOpen: number;
  overdueOpen: number;
  resolvedCount: number;
  projectedNext7d: number;
  saturationIndex: number;
  staffingAdvice: string;
}

export interface TranslationResult {
  targetLang: string;
  translatedText: string;
  glossaryHints: string[];
  statusNote: string;
}

export interface KbArticleLike {
  title?: string;
  category?: string;
  tags?: string[];
  summary?: string;
  steps?: string[];
}

export interface ClassifyFnOutput {
  suggestedCategory: string;
  suggestedDepartment?: string;
  suggestedZone?: string;
  priority?: string;
  urgency?: number;
  severity?: number;
  impact?: number;
}

export interface ChatbotInput {
  message?: string;
  complaints?: ComplaintSummaryInput[];
  kbArticles?: KbArticleLike[];
  classifyFn?: (description: string, location?: string) => ClassifyFnOutput;
}

export interface ChatbotReply {
  intent:
    | "SOS_EMERGENCY"
    | "TICKET_STATUS"
    | "TICKET_NOT_FOUND"
    | "KB_SUGGESTION"
    | "DRAFT_COMPLAINT"
    | "GREETING";
  reply: string;
  action?: "OPEN_SOS" | "OPEN_TICKET" | "OPEN_KB" | "PREFILL_COMPLAINT";
  ticketId?: string;
  draftComplaint?: {
    category: string;
    department: string;
    campus_zone: string;
    description: string;
    urgency: number;
    severity: number;
    impact: number;
    priority: string;
  };
}

interface VisualIssueRule {
  label: string;
  category: string;
  priority: "High" | "Medium" | "Low";
  terms: string[];
  action: string;
}

const FRUSTRATION_LEXICON: ReadonlyArray<[string, number]> = [
  ["unacceptable", 24],
  ["terrible", 22],
  ["horrible", 22],
  ["worst", 20],
  ["furious", 25],
  ["harassment", 30],
  ["unsafe", 26],
  ["danger", 26],
  ["emergency", 30],
  ["frustrated", 20],
  ["angry", 22],
  ["ignored", 18],
  ["months", 14],
  ["weeks", 12],
  ["nobody", 15],
  ["still broken", 18],
  ["repeatedly", 16],
  ["urgent", 18],
  ["suffering", 22],
  ["failed", 15],
  ["dirty", 14],
  ["unbearable", 24],
];

const POSITIVE_LEXICON: ReadonlyArray<[string, number]> = [
  ["thank", -14],
  ["appreciate", -15],
  ["resolved", -12],
  ["suggestion", -12],
  ["please consider", -10],
  ["kindly", -8],
  ["helpful", -12],
  ["good", -10],
];

const VISUAL_ISSUE_RULES: readonly VisualIssueRule[] = [
  {
    label: "Water Leakage",
    category: "Hostel",
    priority: "High",
    terms: [
      "leak",
      "water",
      "pipe",
      "flood",
      "drip",
      "seepage",
      "geyser",
      "tap",
      "puddle",
      "moisture",
      "damp",
    ],
    action: "Dispatch plumbing team to shut isolation valve, dry area, and replace damaged seal.",
  },
  {
    label: "Electrical Fault",
    category: "Safety & Ethics",
    priority: "High",
    terms: [
      "spark",
      "wire",
      "cable",
      "short",
      "circuit",
      "burn",
      "socket",
      "switch",
      "panel",
      "shock",
      "flicker",
      "bulb",
    ],
    action:
      "Isolate breaker immediately and assign licensed campus electrician for load & insulation test.",
  },
  {
    label: "Damaged Furniture",
    category: "Classroom",
    priority: "Medium",
    terms: [
      "chair",
      "bench",
      "desk",
      "table",
      "broken",
      "door",
      "hinge",
      "cupboard",
      "bed",
      "mattress",
      "furniture",
      "wood",
    ],
    action:
      "Tag asset in maintenance inventory and schedule carpentry/metalwork repair or replacement.",
  },
  {
    label: "Garbage Accumulation",
    category: "Canteen",
    priority: "Medium",
    terms: [
      "garbage",
      "trash",
      "waste",
      "bin",
      "overflow",
      "litter",
      "smell",
      "dump",
      "plastic",
      "debris",
    ],
    action: "Dispatch housekeeping sanitation cart immediately and increase bin clearance frequency.",
  },
  {
    label: "Sanitation Issue",
    category: "Hostel",
    priority: "High",
    terms: [
      "toilet",
      "washroom",
      "bathroom",
      "drain",
      "clog",
      "sewage",
      "hygiene",
      "dirty",
      "mold",
      "restroom",
    ],
    action: "Schedule deep sanitization, drain jetting, and hygiene audit for the block.",
  },
  {
    label: "Network Hardware",
    category: "IT & Wi-Fi",
    priority: "Medium",
    terms: [
      "router",
      "wifi",
      "access point",
      "ethernet",
      "switch",
      "projector",
      "hdmi",
      "screen",
      "hardware",
      "port",
    ],
    action: "Inspect PoE port status, test cable termination, and swap faulty transceiver if needed.",
  },
];

const PHRASE_DICTIONARY: Record<string, Record<string, string>> = {
  kn: {
    Pending: "ಬಾಕಿ ಇದೆ",
    "In Progress": "ಪ್ರಗತಿಯಲ್ಲಿದೆ",
    Escalated: "ಉನ್ನತೀಕರಿಸಲಾಗಿದೆ",
    Resolved: "ಪರಿಹರಿಸಲಾಗಿದೆ",
    High: "ಹೆಚ್ಚು",
    Medium: "ಮಧ್ಯಮ",
    Low: "ಕಡಿಮೆ",
    water: "ನೀರು",
    hostel: "ಹಾಸ್ಟೆಲ್",
    wifi: "ವೈ-ಫೈ",
    classroom: "ತರಗತಿ ಕೊಠಡಿ",
    library: "ಗ್ರಂಥಾಲಯ",
    canteen: "ಕ್ಯಾಂಟೀನ್",
    bus: "ಬಸ್",
    electricity: "ವಿದ್ಯುತ್",
    emergency: "ತುರ್ತು ಪರಿಸ್ಥಿತಿ",
    leak: "ಸೋರಿಕೆ",
    broken: "ಮುರಿದಿದೆ",
    clean: "ಸ್ವಚ್ಛಗೊಳಿಸಿ",
    resolvedNotice: "ನಿಮ್ಮ ದೂರು ಪರಿಶೀಲನೆಯಲ್ಲಿದೆ / ಪರಿಹರಿಸಲಾಗಿದೆ.",
  },
  hi: {
    Pending: "लंबित",
    "In Progress": "प्रगति पर",
    Escalated: "उच्च स्तर पर भेजा गया",
    Resolved: "समाधान हो गया",
    High: "उच्च",
    Medium: "मध्यम",
    Low: "निम्न",
    water: "पानी",
    hostel: "हॉस्टल",
    wifi: "वाई-फाई",
    classroom: "कक्षा",
    library: "पुस्तकालय",
    canteen: "कैंटीन",
    bus: "बस",
    electricity: "बिजली",
    emergency: "आपातकाल",
    leak: "रिसाव",
    broken: "टूटा हुआ",
    clean: "सफाई",
    resolvedNotice: "आपकी शिकायत की समीक्षा/समाधान किया जा रहा है।",
  },
  ta: {
    Pending: "நிலுவையில்",
    "In Progress": "நடைபெறுகிறது",
    Escalated: "மேல்முறையீடு",
    Resolved: "தீர்வு காணப்பட்டது",
    High: "அதிகம்",
    Medium: "நடுத்தரம்",
    Low: "குறைவு",
    water: "தண்ணீர்",
    hostel: "விடுதி",
    wifi: "வைஃபை",
    classroom: "வகுப்பறை",
    library: "நூலகம்",
    canteen: "உணவகம்",
    bus: "பேருந்து",
    emergency: "அவசரம்",
    resolvedNotice: "உங்கள் புகார் பரிசீலனையில் உள்ளது.",
  },
};

export function analyzeSentiment(text = ""): SentimentResult {
  const lower = String(text || "").toLowerCase();
  const exclamations = (String(text || "").match(/!/g) || []).length;
  const capsWords = (String(text || "").match(/\b[A-Z]{4,}\b/g) || []).length;

  let frustration = 22 + Math.min(20, exclamations * 6 + capsWords * 5);
  const indicators: string[] = [];

  for (const [term, weight] of FRUSTRATION_LEXICON) {
    if (lower.includes(term)) {
      frustration += weight;
      indicators.push(term);
    }
  }
  for (const [term, delta] of POSITIVE_LEXICON) {
    if (lower.includes(term)) {
      frustration += delta;
      indicators.push(term);
    }
  }

  const frustrationLevel = Math.max(5, Math.min(99, Math.round(frustration)));
  const score = Number(((50 - frustrationLevel) / 50).toFixed(2));

  let label: SentimentLabel = "Neutral";
  if (frustrationLevel >= 78) label = "Distressed";
  else if (frustrationLevel >= 60) label = "Frustrated";
  else if (frustrationLevel >= 45) label = "Concerned";
  else if (frustrationLevel <= 22) label = "Constructive";

  return {
    label,
    score,
    frustrationLevel,
    emotionIndicators: indicators.slice(0, 5),
  };
}

export function inspectMediaEvidence({
  filename = "",
  mimeType = "",
  visualHints = "",
  description = "",
}: MediaInspectInput = {}): MediaInspectionResult {
  const corpus = `${filename} ${visualHints} ${description}`.toLowerCase();
  const findings: MediaFinding[] = [];

  for (const rule of VISUAL_ISSUE_RULES) {
    const matched = rule.terms.filter((term) => corpus.includes(term));
    if (matched.length > 0) {
      findings.push({
        defectType: rule.label,
        suggestedCategory: rule.category,
        recommendedPriority: rule.priority,
        confidence: Math.min(96, 62 + matched.length * 10),
        signals: matched,
        recommendedAction: rule.action,
      });
    }
  }

  if (findings.length === 0) {
    const isVideo = String(mimeType).startsWith("video/");
    findings.push({
      defectType: isVideo ? "Video Incident Capture" : "General Infrastructure Evidence",
      suggestedCategory: "Other",
      recommendedPriority: "Medium",
      confidence: 58,
      signals: [mimeType || "media-upload"],
      recommendedAction:
        "Attach a brief caption or room tag so department staff can dispatch tools accurately.",
    });
  }

  return {
    analyzedAt: new Date().toISOString(),
    mediaKind: String(mimeType).startsWith("video/") ? "Video" : "Image",
    findings: findings.sort((a, b) => b.confidence - a.confidence),
  };
}

export function summarizeComplaintThread(complaint: ComplaintSummaryInput = {}): string {
  const sentiment =
    complaint.sentiment && complaint.sentiment.label
      ? {
          label: complaint.sentiment.label,
          frustrationLevel: complaint.sentiment.frustrationLevel ?? 25,
        }
      : analyzeSentiment(complaint.description || "");
  const commentsCount = Array.isArray(complaint.comments) ? complaint.comments.length : 0;
  const lastComment =
    commentsCount > 0 && complaint.comments ? complaint.comments[commentsCount - 1] : null;
  const descWords = String(complaint.description || "")
    .trim()
    .split(/\s+/);
  const shortCore =
    descWords.length > 24
      ? `${descWords.slice(0, 24).join(" ")}...`
      : String(complaint.description || "");

  const slaNote = complaint.is_overdue
    ? `SLA overdue (${complaint.sla_hours || 72}h threshold exceeded).`
    : `Within ${complaint.sla_hours || 72}h SLA window.`;

  const lines: string[] = [
    `Ticket ${complaint.complaint_id || "NEW"} (${complaint.category || "General"} · ${complaint.priority || "Medium"} priority, ${complaint.status || "Pending"}) at ${complaint.location || complaint.campus_zone || "Campus"}.`,
    `Core Issue: ${shortCore}`,
    `Emotional Tone: ${sentiment.label} (Frustration ${sentiment.frustrationLevel}%). ${slaNote}`,
  ];
  if (lastComment) {
    lines.push(
      `Latest Update (${lastComment.author || "User"}): "${String(lastComment.message || "").slice(0, 110)}"`
    );
  }
  if ((complaint.reopen_count || 0) > 0) {
    lines.push(
      `Attention: Reopened ${complaint.reopen_count} time(s); requires root-cause verification.`
    );
  }
  return lines.join(" ");
}

interface RecurringCluster {
  category: string;
  zone: string;
  count: number;
  openCount: number;
  reopenedCount: number;
  ticketIds: string[];
}

export function detectRecurringIssues(
  complaints: ComplaintSummaryInput[] = []
): RecurringIssue[] {
  const clusters = new Map<string, RecurringCluster>();
  for (const c of complaints) {
    if (c.is_archived) continue;
    const zone = c.campus_zone || c.location || "Campus-wide";
    const key = `${c.category || "Other"}::${zone}`;
    const entry: RecurringCluster = clusters.get(key) || {
      category: c.category || "Other",
      zone,
      count: 0,
      openCount: 0,
      reopenedCount: 0,
      ticketIds: [],
    };
    entry.count += 1;
    if (c.status !== "Resolved") entry.openCount += 1;
    entry.reopenedCount += Number(c.reopen_count || 0);
    if (c.complaint_id) entry.ticketIds.push(c.complaint_id);
    clusters.set(key, entry);
  }

  return Array.from(clusters.values())
    .filter((item) => item.count >= 2 || item.reopenedCount > 0)
    .sort((a, b) => b.count + b.openCount - (a.count + a.openCount))
    .slice(0, 6)
    .map((item) => ({
      ...item,
      permanentMeasure:
        item.category === "Hostel"
          ? `Replace aging valves/heaters in ${item.zone} under scheduled preventive maintenance.`
          : item.category === "IT & Wi-Fi"
            ? `Upgrade AP density & controller failover in ${item.zone}.`
            : item.category === "Classroom"
              ? `Standardize weekly AV/furniture inspection checklist for ${item.zone}.`
              : `Conduct root-cause engineering review and allocate dedicated preventive budget for ${item.zone}.`,
    }));
}

interface DepartmentAggregate {
  department: string;
  openCount: number;
  highPriorityOpen: number;
  overdueOpen: number;
  resolvedCount: number;
}

export function forecastDepartmentWorkload(
  complaints: ComplaintSummaryInput[] = []
): DepartmentWorkloadForecast[] {
  const byDept = new Map<string, DepartmentAggregate>();
  for (const c of complaints) {
    if (c.is_archived) continue;
    const dept = c.department || c.category || "General Administration";
    const entry: DepartmentAggregate = byDept.get(dept) || {
      department: dept,
      openCount: 0,
      highPriorityOpen: 0,
      overdueOpen: 0,
      resolvedCount: 0,
    };
    if (c.status === "Resolved") {
      entry.resolvedCount += 1;
    } else {
      entry.openCount += 1;
      if (c.priority === "High") entry.highPriorityOpen += 1;
      if (c.is_overdue) entry.overdueOpen += 1;
    }
    byDept.set(dept, entry);
  }

  return Array.from(byDept.values())
    .map((entry) => {
      const projectedNext7d = Math.max(
        1,
        Math.round(entry.openCount * 1.25 + entry.highPriorityOpen * 0.5)
      );
      const saturationIndex = Math.min(
        100,
        entry.openCount * 14 + entry.overdueOpen * 18 + entry.highPriorityOpen * 10
      );
      return {
        ...entry,
        projectedNext7d,
        saturationIndex,
        staffingAdvice:
          saturationIndex >= 70
            ? "Critical load: assign floating technician / backup coordinator immediately."
            : saturationIndex >= 40
              ? "Moderate load: prioritize overdue & high-severity queue."
              : "Balanced capacity: SLA targets well within threshold.",
      };
    })
    .sort((a, b) => b.saturationIndex - a.saturationIndex);
}

export function translateTextPhrase(
  text = "",
  targetLang = "kn"
): TranslationResult | string {
  const lang = PHRASE_DICTIONARY[targetLang] ? targetLang : "kn";
  const dict = PHRASE_DICTIONARY[lang];
  const raw = String(text || "").trim();
  if (!raw) return "";
  if (dict[raw]) return dict[raw];

  const words = raw.split(/\s+/);
  const translatedWords = words.map((word) => {
    const clean = word.replace(/[^a-zA-Z-]/g, "").toLowerCase();
    return dict[clean] || dict[word] || word;
  });
  const glossaryHits = Object.entries(dict)
    .filter(([k]) => raw.toLowerCase().includes(k.toLowerCase()))
    .map(([k, v]) => `${k} -> ${v}`);

  return {
    targetLang: lang,
    translatedText: translatedWords.join(" "),
    glossaryHints: glossaryHits,
    statusNote: dict.resolvedNotice || "",
  };
}

export function generateChatbotReply({
  message = "",
  complaints = [],
  kbArticles = [],
  classifyFn,
}: ChatbotInput = {}): ChatbotReply {
  const msg = String(message || "").trim();
  const lower = msg.toLowerCase();

  // 1) Emergency detection
  if (
    /\b(sos|medical|ambulance|fire|harassment|ragging|assault|bleeding|accident|danger)\b/i.test(
      lower
    )
  ) {
    return {
      intent: "SOS_EMERGENCY",
      reply:
        "I detected an urgent safety/medical situation. Click 'Trigger Emergency SOS' immediately to alert Campus Security, Chief Warden, and Medical Response.",
      action: "OPEN_SOS",
    };
  }

  // 2) Ticket status lookup (e.g., C001)
  const idMatch = msg.match(/\b(C\d{2,4})\b/i);
  if (idMatch) {
    const targetId = idMatch[1].toUpperCase();
    const found = complaints.find((c) => String(c.complaint_id).toUpperCase() === targetId);
    if (found) {
      return {
        intent: "TICKET_STATUS",
        ticketId: found.complaint_id,
        reply: `Ticket ${found.complaint_id} (${found.category} · ${found.location || found.campus_zone}) is currently "${found.status}" with ${found.priority} priority, assigned to ${found.assigned_to || "Department Desk"}.`,
        action: "OPEN_TICKET",
      };
    }
    return {
      intent: "TICKET_NOT_FOUND",
      reply: `I couldn't find ticket ${targetId} in the active list. You can also check the QR/ID Ticket Tracker in the header.`,
    };
  }

  // 3) Knowledge Base search
  const matchedKb = (kbArticles || []).find((art) => {
    const hay = `${art.title || ""} ${art.category || ""} ${(art.tags || []).join(" ")}`.toLowerCase();
    return lower
      .split(/\s+/)
      .filter((w) => w.length > 3)
      .some((w) => hay.includes(w));
  });
  if (
    matchedKb &&
    /\b(how|fix|help|reset|guide|faq|password|wifi|connect|certificate)\b/i.test(lower)
  ) {
    const stepsText = (matchedKb.steps || [])
      .slice(0, 3)
      .map((s, i) => `${i + 1}. ${s}`)
      .join(" ");
    return {
      intent: "KB_SUGGESTION",
      reply: `Self-service guide "${matchedKb.title || "FAQ"}": ${matchedKb.summary || ""} Quick steps: ${stepsText}`,
      action: "OPEN_KB",
    };
  }

  // 4) Natural-language complaint drafting
  const classification: ClassifyFnOutput =
    typeof classifyFn === "function"
      ? classifyFn(msg)
      : { suggestedCategory: "Other", priority: "Medium", urgency: 3, severity: 3, impact: 3 };
  const sentiment = analyzeSentiment(msg);
  if (msg.length >= 12) {
    return {
      intent: "DRAFT_COMPLAINT",
      reply: `Got it. I classified this under "${classification.suggestedCategory}" (${classification.priority} priority, Tone: ${sentiment.label}). Click "Create Pre-filled Complaint" below to submit it in one tap.`,
      action: "PREFILL_COMPLAINT",
      draftComplaint: {
        category: classification.suggestedCategory,
        department: classification.suggestedDepartment || "",
        campus_zone: classification.suggestedZone || "Main Campus",
        description: msg,
        urgency: classification.urgency || 3,
        severity: classification.severity || 3,
        impact: classification.impact || 3,
        priority: classification.priority || "Medium",
      },
    };
  }

  return {
    intent: "GREETING",
    reply:
      "Hello! Tell me about a campus issue (e.g., 'Water cooler leaking in Block B'), enter a ticket ID like C001 to track it, or type 'SOS' for emergencies.",
  };
}
