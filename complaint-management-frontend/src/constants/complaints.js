export const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:5000";

export const CATEGORIES = [
  "Hostel",
  "Transport",
  "Library",
  "Canteen",
  "Classroom",
  "IT & Wi-Fi",
  "Administration",
  "Other",
];

export const PRIORITIES = ["High", "Medium", "Low"];

export const STATUSES = ["Pending", "In Progress", "Escalated", "Resolved"];

export const CATEGORY_ASSIGNMENTS = {
  Hostel: "Hostel Manager",
  Transport: "Transport Manager",
  Library: "Librarian",
  Canteen: "Canteen Manager",
  Classroom: "Technical Staff",
  "IT & Wi-Fi": "IT Support Desk",
  Administration: "Admin Officer",
  Other: "College Administration",
};

export const ASSIGNEES = Array.from(
  new Set(Object.values(CATEGORY_ASSIGNMENTS))
);

export function getAssignedPerson(category) {
  return CATEGORY_ASSIGNMENTS[category] || "College Administration";
}

export function getNextComplaintId(complaints) {
  const largestId = complaints.reduce((max, complaint) => {
    const match = String(complaint.complaint_id || "").match(/^C(\d+)$/i);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `C${String(largestId + 1).padStart(3, "0")}`;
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
    return factor * collator.compare(String(a[key] || ""), String(b[key] || ""));
  });
}

export function exportComplaintsToCsv(complaints) {
  const headers = [
    "Complaint ID",
    "Student Name",
    "Student ID",
    "Email",
    "Category",
    "Location",
    "Description",
    "Priority",
    "Status",
    "Assigned To",
    "Date Submitted",
    "Resolution Date",
    "Feedback",
    "Rating",
  ];

  const escapeCell = (value) => {
    const str = String(value ?? "");
    if (/[",\r\n]/.test(str)) {
      return `"${str.replaceAll('"', '""')}"`;
    }
    return str;
  };

  const rows = complaints.map((c) => [
    c.complaint_id,
    c.student_name,
    c.student_id || "",
    c.student_email || "",
    c.category,
    c.location || "",
    c.description,
    c.priority,
    c.status,
    c.assigned_to || "",
    c.date_submitted || "",
    c.resolution_date || "",
    c.feedback || "",
    c.rating ?? "",
  ]);

  const csvContent = [headers, ...rows]
    .map((row) => row.map(escapeCell).join(","))
    .join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `complaints-export-${new Date().toISOString().split("T")[0]}.csv`;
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
  link.download = `complaints-export-${new Date().toISOString().split("T")[0]}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export const DEMO_COMPLAINTS = [
  {
    complaint_id: "C001",
    student_name: "Aarav Sharma",
    student_id: "STU-2026-014",
    student_email: "aarav.sharma@campus.edu",
    category: "Hostel",
    location: "Block B · Room 204",
    description:
      "Hot water geyser has not been heating since Tuesday morning and the bathroom exhaust fan makes a loud rattling sound.",
    priority: "High",
    status: "In Progress",
    assigned_to: "Hostel Manager",
    date_submitted: "2026-12-01",
    resolution_date: null,
    feedback: null,
    rating: null,
    history: [
      {
        action: "Submitted",
        status: "Pending",
        note: "Complaint logged under Hostel and assigned to Hostel Manager.",
        actor: "Aarav Sharma",
        timestamp: "2026-12-01T09:15:00.000Z",
      },
      {
        action: "Status changed: Pending → In Progress",
        status: "In Progress",
        note: "Plumbing & electrical technician scheduled for inspection.",
        actor: "Hostel Manager",
        timestamp: "2026-12-02T11:30:00.000Z",
      },
    ],
    comments: [
      {
        _id: "demo-c1",
        author: "Hostel Manager",
        role: "Staff",
        message: "Technician inspected the heating element; replacement coil ordered.",
        created_at: "2026-12-02T14:20:00.000Z",
      },
    ],
  },
  {
    complaint_id: "C002",
    student_name: "Priya Nair",
    student_id: "STU-2026-042",
    student_email: "priya.nair@campus.edu",
    category: "IT & Wi-Fi",
    location: "Central Library · 2nd Floor",
    description:
      "Campus Wi-Fi drops every 10 minutes in the quiet reading zone, preventing access to online journal portals.",
    priority: "High",
    status: "Escalated",
    assigned_to: "IT Support Desk",
    date_submitted: "2026-12-02",
    resolution_date: null,
    feedback: "Escalated to core network team for access point firmware upgrade.",
    rating: null,
    history: [
      {
        action: "Submitted",
        status: "Pending",
        note: "Complaint logged under IT & Wi-Fi and assigned to IT Support Desk.",
        actor: "Priya Nair",
        timestamp: "2026-12-02T10:00:00.000Z",
      },
      {
        action: "Status changed: Pending → Escalated",
        status: "Escalated",
        note: "Multiple APs dropping DHCP leases on 2nd floor.",
        actor: "IT Support Desk",
        timestamp: "2026-12-03T16:10:00.000Z",
      },
    ],
    comments: [],
  },
  {
    complaint_id: "C003",
    student_name: "Rohan Verma",
    student_id: "STU-2026-089",
    student_email: "rohan.v@campus.edu",
    category: "Transport",
    location: "Route 4 · Main Gate",
    description:
      "Morning shuttle bus arrived 25 minutes late three days in a row, causing students to miss the 8:30 AM lab.",
    priority: "Medium",
    status: "Pending",
    assigned_to: "Transport Manager",
    date_submitted: "2026-12-04",
    resolution_date: null,
    feedback: null,
    rating: null,
    history: [
      {
        action: "Submitted",
        status: "Pending",
        note: "Complaint logged under Transport and assigned to Transport Manager.",
        actor: "Rohan Verma",
        timestamp: "2026-12-04T08:50:00.000Z",
      },
    ],
    comments: [],
  },
  {
    complaint_id: "C004",
    student_name: "Meera Krishnan",
    student_id: "STU-2026-103",
    student_email: "meera.k@campus.edu",
    category: "Classroom",
    location: "Academic Block A · LH-102",
    description:
      "Overhead projector displays a heavy yellow tint and HDMI port is loose at the lectern.",
    priority: "Medium",
    status: "Resolved",
    assigned_to: "Technical Staff",
    date_submitted: "2026-11-28",
    resolution_date: "2026-11-30",
    feedback: "Replaced faulty HDMI coupler and recalibrated projector color wheel.",
    rating: 5,
    history: [
      {
        action: "Submitted",
        status: "Pending",
        note: "Complaint logged under Classroom and assigned to Technical Staff.",
        actor: "Meera Krishnan",
        timestamp: "2026-11-28T11:00:00.000Z",
      },
      {
        action: "Status changed: Pending → Resolved",
        status: "Resolved",
        note: "Replaced faulty HDMI coupler and recalibrated projector color wheel.",
        actor: "Technical Staff",
        timestamp: "2026-11-30T15:40:00.000Z",
      },
    ],
    comments: [
      {
        _id: "demo-c2",
        author: "Meera Krishnan",
        role: "Student",
        message: "Works great now, thank you for fixing it before Monday's seminar!",
        created_at: "2026-12-01T09:00:00.000Z",
      },
    ],
  },
  {
    complaint_id: "C005",
    student_name: "Kabir Patel",
    student_id: "STU-2026-067",
    student_email: "kabir.patel@campus.edu",
    category: "Canteen",
    location: "Main Food Court",
    description:
      "Drinking water dispenser near the north counter has low flow and filter indicator light is blinking red.",
    priority: "Low",
    status: "Resolved",
    assigned_to: "Canteen Manager",
    date_submitted: "2026-11-29",
    resolution_date: "2026-12-01",
    feedback: "RO cartridge replaced and dispenser sanitized.",
    rating: 4,
    history: [
      {
        action: "Submitted",
        status: "Pending",
        note: "Complaint logged under Canteen and assigned to Canteen Manager.",
        actor: "Kabir Patel",
        timestamp: "2026-11-29T13:15:00.000Z",
      },
      {
        action: "Status changed: Pending → Resolved",
        status: "Resolved",
        note: "RO cartridge replaced and dispenser sanitized.",
        actor: "Canteen Manager",
        timestamp: "2026-12-01T10:30:00.000Z",
      },
    ],
    comments: [],
  },
  {
    complaint_id: "C006",
    student_name: "Ananya Iyer",
    student_id: "STU-2026-121",
    student_email: "ananya.iyer@campus.edu",
    category: "Library",
    location: "Reference Wing · Desk 12",
    description:
      "Two power outlets along the reference study desk are sparking slightly when laptop chargers are plugged in.",
    priority: "High",
    status: "Pending",
    assigned_to: "Librarian",
    date_submitted: "2026-12-05",
    resolution_date: null,
    feedback: null,
    rating: null,
    history: [
      {
        action: "Submitted",
        status: "Pending",
        note: "Complaint logged under Library and assigned to Librarian.",
        actor: "Ananya Iyer",
        timestamp: "2026-12-05T07:45:00.000Z",
      },
    ],
    comments: [],
  },
];
