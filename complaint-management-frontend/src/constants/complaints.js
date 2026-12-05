import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import writeXlsxFile from "write-excel-file/browser";

export const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  (typeof window !== "undefined" &&
  window.location?.origin &&
  !["5173", "4173"].includes(window.location.port)
    ? window.location.origin
    : "http://localhost:5000");

export const ROLES = [
  "Student",
  "Faculty",
  "Department Coordinator",
  "HOD",
  "Administrator",
];

export const CATEGORIES = [
  "Hostel",
  "Transport",
  "Library",
  "Canteen",
  "Classroom",
  "IT & Wi-Fi",
  "Administration",
  "Safety & Ethics",
  "Other",
];

export const PRIORITIES = ["High", "Medium", "Low"];
export const STATUSES = ["Pending", "In Progress", "Escalated", "Resolved"];

export const CAMPUS_ZONES = [
  "Hostel Block B",
  "Central Library",
  "Academic Block A",
  "Main Food Court",
  "Transport Hub",
  "IT & Network Center",
  "Admin Block",
  "Main Gate & Security",
  "Sports Complex",
];

export const CATEGORY_ASSIGNMENTS = {
  Hostel: "Vikram Menon (Hostel Manager)",
  Transport: "Transport Manager",
  Library: "Librarian",
  Canteen: "Canteen Manager",
  Classroom: "Technical Staff",
  "IT & Wi-Fi": "Suresh Babu (IT Support Desk)",
  Administration: "Admin Officer",
  "Safety & Ethics": "Chief Safety Officer",
  Other: "College Administration",
};

export const CATEGORY_DEPARTMENTS = {
  Hostel: "Hostel & Residential",
  Transport: "Campus Transport",
  Library: "Central Library",
  Canteen: "Food & Catering",
  Classroom: "Academic Facilities",
  "IT & Wi-Fi": "IT & Network Services",
  Administration: "Administration & Exam Cell",
  "Safety & Ethics": "Campus Safety & Grievance Cell",
  Other: "General Administration",
};

export const ASSIGNEES = Array.from(
  new Set([
    ...Object.values(CATEGORY_ASSIGNMENTS),
    "Prof. Raghavendra Kulkarni",
    "Adithya M (System Admin)",
  ])
);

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

// Local NLP Classifier fallback (mirrors backend nlpEngine for offline Demo Mode)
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

// Exports: CSV, JSON, PDF, Excel
export function exportComplaintsToCsv(complaints) {
  const headers = [
    "Complaint ID",
    "Tracking Token",
    "Reporter",
    "Category",
    "Department",
    "Zone",
    "Location",
    "Description",
    "Priority",
    "Score",
    "Status",
    "Assigned To",
    "Submitted",
    "SLA Due",
    "Resolved",
    "Rating",
  ];
  const escapeCell = (value) => {
    let str = String(value ?? "");
    // Prevent CSV formula injection in Excel/Calc when cells start with =, +, -, @, tab, or CR
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    return /[",\r\n]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
  };
  const rows = complaints.map((c) => [
    c.complaint_id,
    c.tracking_token || "",
    c.is_anonymous ? "Anonymous" : c.student_name,
    c.category,
    c.department || "",
    c.campus_zone || "",
    c.location || "",
    c.description,
    c.priority,
    c.priority_score || "",
    c.status,
    c.assigned_to || "",
    c.date_submitted || "",
    c.sla_due_at ? c.sla_due_at.slice(0, 10) : "",
    c.resolution_date || "",
    c.rating ?? "",
  ]);
  const csvContent = [headers, ...rows].map((row) => row.map(escapeCell).join(",")).join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `cms-complaints-${new Date().toISOString().split("T")[0]}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function exportComplaintsToJson(complaints) {
  const blob = new Blob([JSON.stringify(complaints, null, 2)], {
    type: "application/json;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `cms-complaints-${new Date().toISOString().split("T")[0]}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function exportComplaintsToExcel(complaints, title = "Campus Complaints Report") {
  const headers = [
    "Ticket ID",
    "Tracking Token",
    "Reporter",
    "Category",
    "Department",
    "Zone",
    "Location",
    "Priority",
    "Priority Score",
    "Status",
    "Assigned To",
    "Date Submitted",
    "Resolution Date",
    "SLA Overdue",
    "Rating",
    "Description",
  ];

  const headerRow = headers.map((h) => ({ value: h, fontWeight: "bold" }));
  const dataRows = complaints.map((c) => [
    { type: String, value: String(c.complaint_id || "") },
    { type: String, value: String(c.tracking_token || "") },
    { type: String, value: c.is_anonymous ? "Anonymous Reporter" : String(c.student_name || "") },
    { type: String, value: String(c.category || "") },
    { type: String, value: String(c.department || "") },
    { type: String, value: String(c.campus_zone || "") },
    { type: String, value: String(c.location || "") },
    { type: String, value: String(c.priority || "") },
    { type: Number, value: Number(c.priority_score || 0) },
    { type: String, value: String(c.status || "") },
    { type: String, value: String(c.assigned_to || "") },
    { type: String, value: String(c.date_submitted || "") },
    { type: String, value: String(c.resolution_date || "") },
    { type: String, value: c.is_overdue ? "Yes" : "No" },
    { type: String, value: c.rating != null ? String(c.rating) : "" },
    { type: String, value: String(c.description || "") },
  ]);

  await writeXlsxFile([headerRow, ...dataRows], {
    fileName: `${title.toLowerCase().replace(/\s+/g, "-")}-${new Date().toISOString().split("T")[0]}.xlsx`,
  });
}

export function exportComplaintsToPdf(complaints, { title = "Campus Grievance & CMS Report", dateFrom = "", dateTo = "", department = "All" } = {}) {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  doc.setFontSize(16);
  doc.text(title, 40, 40);
  doc.setFontSize(10);
  doc.text(
    `Generated: ${new Date().toLocaleString()} | Department: ${department} | Date Range: ${dateFrom || "Start"} to ${dateTo || "Present"} | Total: ${complaints.length}`,
    40,
    58
  );

  autoTable(doc, {
    startY: 74,
    head: [["ID", "Reporter", "Category", "Department", "Priority", "Status", "Assignee", "Submitted", "Resolved"]],
    body: complaints.map((c) => [
      c.complaint_id,
      c.is_anonymous ? "Anonymous" : c.student_name,
      c.category,
      c.department || "—",
      `${c.priority} (${c.priority_score || 27})`,
      c.status,
      c.assigned_to || "—",
      c.date_submitted || "—",
      c.resolution_date || "—",
    ]),
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [29, 78, 216] },
  });

  doc.save(`cms-report-${new Date().toISOString().split("T")[0]}.pdf`);
}

// Demo Seed Datasets for Offline Preview
export const DEMO_USERS = [
  { id: "u1", name: "Aarav Sharma", email: "student@campus.edu", role: "Student", department: "Computer Science", studentOrStaffId: "STU-2026-014", isAvailable: true },
  { id: "u2", name: "Dr. Kavita Rao", email: "faculty@campus.edu", role: "Faculty", department: "Computer Science", studentOrStaffId: "FAC-2026-009", isAvailable: true },
  { id: "u3", name: "Vikram Menon (Hostel Manager)", email: "coord@campus.edu", role: "Department Coordinator", department: "Hostel & Residential", studentOrStaffId: "STAFF-2026-021", isAvailable: true },
  { id: "u4", name: "Suresh Babu (IT Support Desk)", email: "itcoord@campus.edu", role: "Department Coordinator", department: "IT & Network Services", studentOrStaffId: "STAFF-2026-022", isAvailable: true },
  { id: "u5", name: "Prof. Raghavendra Kulkarni", email: "hod@campus.edu", role: "HOD", department: "IT & Network Services", studentOrStaffId: "HOD-2026-003", isAvailable: true },
  { id: "u6", name: "Adithya M (System Admin)", email: "admin@campus.edu", role: "Administrator", department: "Central Administration", studentOrStaffId: "ADM-2026-001", isAvailable: true },
];

export const DEMO_CONFIG = {
  categories: CATEGORIES,
  priorities: PRIORITIES,
  workflowStages: STATUSES,
  slaHoursByPriority: { High: 24, Medium: 72, Low: 120 },
  retentionDays: 180,
  scheduledReports: {
    enabled: true,
    frequency: "Weekly",
    recipients: ["admin@campus.edu", "hod@campus.edu"],
    lastRunAt: "2026-12-01T08:00:00.000Z",
  },
  notificationChannels: {
    emailEnabled: true,
    smsEnabled: true,
    whatsappEnabled: true,
  },
  erpIntegration: {
    enabled: true,
    providerName: "CampusSIS / Institutional ERP",
    endpointUrl: "https://erp.campus.edu/api/v1/sync",
    emailService: "Institutional SMTP / Google Workspace",
    lastSyncAt: "2026-12-05T06:00:00.000Z",
    syncedRecords: 1420,
  },
};

export const DEMO_KB_ARTICLES = [
  {
    _id: "kb1",
    title: "Campus Wi-Fi disconnects frequently or fails DHCP login",
    title_kn: "ಕ್ಯಾಂಪಸ್ ವೈ-ಫೈ ಪದೇ ಪದೇ ಕಡಿತಗೊಳ್ಳುವುದು",
    category: "IT & Wi-Fi",
    tags: ["wifi", "wi-fi", "network", "dhcp", "disconnect", "portal"],
    summary: "Forget CampusNet-5G, disable Private MAC rotation, and renew your DHCP lease.",
    summary_kn: "CampusNet ಪ್ರೊಫೈಲ್ ಮರುಹೊಂದಿಸಿ ಮತ್ತು Private MAC ವಿಳಾಸವನ್ನು ಆಫ್ ಮಾಡಿ.",
    steps: [
      "Forget 'CampusNet-5G' in device Wi-Fi settings.",
      "Disable Private/Randomized MAC address for CampusNet.",
      "Reconnect with institutional email and ERP password.",
    ],
    helpfulCount: 34,
  },
  {
    _id: "kb2",
    title: "Classroom Projector shows No Signal or Yellow Tint",
    title_kn: "ತರಗತಿ ಪ್ರೊಜೆಕ್ಟರ್ ಸಿಗ್ನಲ್ ಇಲ್ಲದಿರುವುದು",
    category: "Classroom",
    tags: ["projector", "hdmi", "lectern", "classroom", "tint"],
    summary: "Verify the lectern HDMI-1 switcher and press Win+P (Duplicate) before raising a ticket.",
    summary_kn: "ಲೆಕ್ಟರ್ನ್ HDMI-1 ಸ್ವಿಚ್ ಪರಿಶೀಲಿಸಿ ಮತ್ತು Win+P ಒತ್ತಿರಿ.",
    steps: [
      "Verify lectern switcher LED is set to HDMI-1.",
      "Reseat HDMI cable firmly and press Win+P -> Duplicate.",
    ],
    helpfulCount: 28,
  },
  {
    _id: "kb3",
    title: "Hostel Hot Water Geyser or Plumbing Request",
    title_kn: "ಹಾಸ್ಟೆಲ್ ಬಿಸಿ ನೀರಿನ ಗೀಸರ್ ದುರಸ್ತಿ",
    category: "Hostel",
    tags: ["hostel", "geyser", "hot water", "plumbing", "bathroom"],
    summary: "Confirm the corridor geyser MCB breaker is ON during 6–9 AM / 6–9 PM windows.",
    summary_kn: "ಬೆಳಿಗ್ಗೆ 6–9 ಮತ್ತು ಸಂಜೆ 6–9 ಗಂಟೆಯ ಸಮಯದಲ್ಲಿ MCB ಸ್ವಿಚ್ ಪರಿಶೀಲಿಸಿ.",
    steps: [
      "Check wing geyser timer window (6–9 AM / 6–9 PM).",
      "Log a High-priority ticket if water leaks or electrical breaker trips.",
    ],
    helpfulCount: 41,
  },
  {
    _id: "kb4",
    title: "How to Submit an Anonymous Sensitive Grievance",
    title_kn: "ಸೂಕ್ಷ್ಮ ದೂರುಗಳನ್ನು ಅನಾಮಧೇಯವಾಗಿ ಸಲ್ಲಿಸುವುದು",
    category: "Safety & Ethics",
    tags: ["anonymous", "safety", "harassment", "ragging", "privacy"],
    summary: "Enable 'Submit Anonymously' to mask your name, ID, and email from department staff.",
    summary_kn: "ನಿಮ್ಮ ಗುರುತನ್ನು ಗೌಪ್ಯವಾಗಿಡಲು 'ಅನಾಮಧೇಯವಾಗಿ ಸಲ್ಲಿಸಿ' ಆಯ್ಕೆಮಾಡಿ.",
    steps: [
      "Toggle 'Submit Anonymously' inside the Submit Complaint modal.",
      "Save your generated Ticket ID & QR code for private status tracking.",
    ],
    helpfulCount: 52,
  },
];

export const DEMO_COMPLAINTS = [
  {
    complaint_id: "C001",
    tracking_token: "TRK-8841A",
    reporter_role: "Student",
    is_anonymous: false,
    student_name: "Aarav Sharma",
    student_id: "STU-2026-014",
    student_email: "student@campus.edu",
    category: "Hostel",
    department: "Hostel & Residential",
    campus_zone: "Hostel Block B",
    location: "Block B · Room 204",
    description:
      "Hot water geyser has not been heating since Tuesday morning and the bathroom exhaust fan makes a loud rattling sound.",
    urgency: 4,
    severity: 4,
    impact: 3,
    priority_score: 48,
    priority: "High",
    status: "In Progress",
    assigned_to: "Vikram Menon (Hostel Manager)",
    date_submitted: "2026-12-01",
    sla_hours: 24,
    sla_due_at: "2026-12-02T09:15:00.000Z",
    is_overdue: true,
    resolution_date: null,
    feedback: null,
    rating: null,
    upvote_count: 3,
    approval: { required: false, status: "None" },
    ai_classification: { suggestedCategory: "Hostel", confidence: 94, keywords: ["geyser", "hot water"] },
    history: [
      { action: "Submitted", status: "Pending", note: "Assigned to Vikram Menon.", actor: "Aarav Sharma", timestamp: "2026-12-01T09:15:00.000Z" },
      { action: "Status changed: Pending → In Progress", status: "In Progress", note: "Replacement coil ordered.", actor: "Vikram Menon (Hostel Manager)", timestamp: "2026-12-02T11:30:00.000Z" },
    ],
    comments: [
      { _id: "dc1", author: "Vikram Menon (Hostel Manager)", role: "Department Coordinator", message: "Technician inspected the heating element; replacement coil ordered.", created_at: "2026-12-02T14:20:00.000Z" },
    ],
  },
  {
    complaint_id: "C002",
    tracking_token: "TRK-9920B",
    reporter_role: "Student",
    is_anonymous: false,
    student_name: "Priya Nair",
    student_id: "STU-2026-042",
    student_email: "priya.nair@campus.edu",
    category: "IT & Wi-Fi",
    department: "IT & Network Services",
    campus_zone: "Central Library",
    location: "Central Library · 2nd Floor",
    description:
      "Campus Wi-Fi drops every 10 minutes in the quiet reading zone, preventing access to online journal portals.",
    urgency: 5,
    severity: 4,
    impact: 4,
    priority_score: 80,
    priority: "High",
    status: "Escalated",
    assigned_to: "Suresh Babu (IT Support Desk)",
    date_submitted: "2026-12-02",
    sla_hours: 24,
    sla_due_at: "2026-12-03T10:00:00.000Z",
    is_overdue: true,
    resolution_date: null,
    feedback: "Escalated to core network team for access point firmware upgrade.",
    rating: null,
    upvote_count: 11,
    approval: {
      required: true,
      status: "Pending HOD Approval",
      requestedBy: "Suresh Babu (IT Support Desk)",
      targetDepartment: "IT & Network Services",
      note: "Requires hardware replacement approval for 3 enterprise AP units.",
    },
    ai_classification: { suggestedCategory: "IT & Wi-Fi", confidence: 96, keywords: ["wi-fi", "portal"] },
    history: [
      { action: "Submitted", status: "Pending", note: "Assigned to IT Support Desk.", actor: "Priya Nair", timestamp: "2026-12-02T10:00:00.000Z" },
      { action: "Escalated & Approval Requested", status: "Escalated", note: "HOD approval requested.", actor: "Suresh Babu (IT Support Desk)", timestamp: "2026-12-03T16:10:00.000Z" },
    ],
    comments: [],
  },
  {
    complaint_id: "C003",
    tracking_token: "TRK-3104C",
    reporter_role: "Student",
    is_anonymous: false,
    student_name: "Rohan Verma",
    student_id: "STU-2026-089",
    student_email: "rohan.v@campus.edu",
    category: "Transport",
    department: "Campus Transport",
    campus_zone: "Transport Hub",
    location: "Route 4 · Main Gate",
    description:
      "Morning shuttle bus arrived 25 minutes late three days in a row, causing students to miss the 8:30 AM lab.",
    urgency: 3,
    severity: 3,
    impact: 4,
    priority_score: 36,
    priority: "Medium",
    status: "Pending",
    assigned_to: "Transport Manager",
    date_submitted: "2026-12-04",
    sla_hours: 72,
    sla_due_at: "2026-12-07T08:50:00.000Z",
    is_overdue: false,
    resolution_date: null,
    feedback: null,
    rating: null,
    upvote_count: 7,
    approval: { required: false, status: "None" },
    ai_classification: { suggestedCategory: "Transport", confidence: 92, keywords: ["shuttle", "bus"] },
    history: [
      { action: "Submitted", status: "Pending", note: "Logged under Campus Transport.", actor: "Rohan Verma", timestamp: "2026-12-04T08:50:00.000Z" },
    ],
    comments: [],
  },
  {
    complaint_id: "C004",
    tracking_token: "TRK-4402D",
    reporter_role: "Faculty",
    is_anonymous: false,
    student_name: "Dr. Kavita Rao",
    student_id: "FAC-2026-009",
    student_email: "faculty@campus.edu",
    category: "Classroom",
    department: "Academic Facilities",
    campus_zone: "Academic Block A",
    location: "Academic Block A · LH-102",
    description:
      "Overhead projector displays a heavy yellow tint and HDMI port is loose at the lectern.",
    urgency: 3,
    severity: 3,
    impact: 3,
    priority_score: 27,
    priority: "Medium",
    status: "Resolved",
    assigned_to: "Technical Staff",
    date_submitted: "2026-11-28",
    sla_hours: 72,
    sla_due_at: "2026-12-01T11:00:00.000Z",
    is_overdue: false,
    resolution_date: "2026-11-30",
    feedback: "Replaced faulty HDMI coupler and recalibrated projector color wheel.",
    rating: 5,
    survey: { overall: 5, speed: 5, quality: 5, courtesy: 5, comment: "Fixed swiftly before seminar!" },
    upvote_count: 2,
    approval: { required: false, status: "None" },
    ai_classification: { suggestedCategory: "Classroom", confidence: 95, keywords: ["projector", "hdmi"] },
    history: [
      { action: "Submitted", status: "Pending", note: "Logged under Academic Facilities.", actor: "Dr. Kavita Rao", timestamp: "2026-11-28T11:00:00.000Z" },
      { action: "Status changed: Pending → Resolved", status: "Resolved", note: "HDMI coupler replaced.", actor: "Technical Staff", timestamp: "2026-11-30T15:40:00.000Z" },
    ],
    comments: [],
  },
  {
    complaint_id: "C005",
    tracking_token: "TRK-5521E",
    reporter_role: "Student",
    is_anonymous: false,
    student_name: "Kabir Patel",
    student_id: "STU-2026-067",
    student_email: "kabir.patel@campus.edu",
    category: "Canteen",
    department: "Food & Catering",
    campus_zone: "Main Food Court",
    location: "Main Food Court · North Counter",
    description:
      "Drinking water dispenser near the north counter has low flow and filter indicator light is blinking red.",
    urgency: 2,
    severity: 2,
    impact: 3,
    priority_score: 12,
    priority: "Low",
    status: "Resolved",
    assigned_to: "Canteen Manager",
    date_submitted: "2026-11-29",
    sla_hours: 120,
    sla_due_at: "2026-12-04T13:15:00.000Z",
    is_overdue: false,
    resolution_date: "2026-12-01",
    feedback: "RO cartridge replaced and dispenser sanitized.",
    rating: 4,
    survey: { overall: 4, speed: 4, quality: 5, courtesy: 4, comment: "Clean water restored." },
    upvote_count: 4,
    approval: { required: false, status: "None" },
    ai_classification: { suggestedCategory: "Canteen", confidence: 90, keywords: ["dispenser", "drinking water"] },
    history: [],
    comments: [],
  },
  {
    complaint_id: "C006",
    tracking_token: "TRK-6690F",
    reporter_role: "Student",
    is_anonymous: true,
    anon_alias: "Anonymous Reporter #6690",
    student_name: "Anonymous Reporter #6690",
    student_id: "PROTECTED",
    student_email: "",
    category: "Safety & Ethics",
    department: "Campus Safety & Grievance Cell",
    campus_zone: "Main Gate & Security",
    location: "Reference Wing & Walkway Lighting",
    description:
      "Two power outlets along the reference study desk are sparking when laptop chargers are plugged in, and corridor walkway lights are out after 7 PM.",
    urgency: 5,
    severity: 5,
    impact: 4,
    priority_score: 100,
    priority: "High",
    status: "Pending",
    assigned_to: "Chief Safety Officer",
    date_submitted: "2026-12-05",
    sla_hours: 24,
    sla_due_at: "2026-12-06T07:45:00.000Z",
    is_overdue: false,
    resolution_date: null,
    feedback: null,
    rating: null,
    upvote_count: 5,
    approval: { required: false, status: "None" },
    ai_classification: { suggestedCategory: "Safety & Ethics", confidence: 95, keywords: ["sparking", "safety"] },
    history: [],
    comments: [],
  },
];

export const DEMO_NOTIFICATIONS = [
  {
    _id: "n1",
    channel: "Email",
    event: "SLA_OVERDUE",
    ticketId: "C001",
    subject: "SLA Overdue Alert: C001 (Hostel)",
    message: "Ticket C001 has exceeded its 24h SLA deadline.",
    status: "Delivered",
    read: false,
    createdAt: "2026-12-05T08:00:00.000Z",
  },
  {
    _id: "n2",
    channel: "WhatsApp",
    event: "APPROVAL_REQUESTED",
    ticketId: "C002",
    subject: "HOD Approval Needed: C002 (IT & Wi-Fi)",
    message: "Hardware replacement approval requested by IT Support Desk.",
    status: "Queued (Sandbox)",
    read: false,
    createdAt: "2026-12-05T07:30:00.000Z",
  },
  {
    _id: "n3",
    channel: "SMS",
    event: "SUBMITTED",
    ticketId: "C006",
    subject: "New High-Priority Safety Ticket C006",
    message: "Anonymous safety report logged for Main Gate & Security.",
    status: "Delivered",
    read: true,
    createdAt: "2026-12-05T07:45:00.000Z",
  },
];

export const DEMO_AUDIT_LOGS = [
  {
    _id: "a1",
    actorEmail: "admin@campus.edu",
    actorRole: "Administrator",
    action: "SYSTEM_INITIALIZED",
    targetType: "System",
    targetId: "CMS-v3",
    details: "Initialized Campus Grievance Redressal Platform with RBAC and SLA Engine.",
    createdAt: "2026-12-05T06:00:00.000Z",
  },
  {
    _id: "a2",
    actorEmail: "itcoord@campus.edu",
    actorRole: "Department Coordinator",
    action: "APPROVAL_WORKFLOW",
    targetType: "Complaint",
    targetId: "C002",
    details: "Requested HOD hardware replacement approval.",
    createdAt: "2026-12-03T16:15:00.000Z",
  },
];
