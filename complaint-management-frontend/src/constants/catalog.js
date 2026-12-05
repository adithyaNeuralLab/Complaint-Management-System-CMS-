export const API_BASE_URL =
  import.meta.env?.VITE_API_URL ||
  (typeof window !== "undefined" &&
  window.location?.origin &&
  !["5173", "4173"].includes(window.location.port)
    ? window.location.origin
    : "http://localhost:5000");

export const ROLES = [
  "Student",
  "Parent",
  "Faculty",
  "Department Coordinator",
  "HOD",
  "Administrator",
  "Super Administrator",
];

export const FACILITY_QR_POINTS = [
  { code: "QR-LH102", label: "Academic Block A · LH-102", category: "Classroom", zone: "Academic Block A" },
  { code: "QR-HSB2", label: "Hostel Block B · Wing 2", category: "Hostel", zone: "Hostel Block B" },
  { code: "QR-LIB02", label: "Central Library · Floor 2", category: "IT & Wi-Fi", zone: "Central Library" },
  { code: "QR-LABCS1", label: "CSE Innovation Lab 1", category: "Classroom", zone: "Academic Block A" },
  { code: "QR-CANT1", label: "Main Food Court · North Counter", category: "Canteen", zone: "Main Food Court" },
  { code: "QR-TRN01", label: "Transport Hub · Shuttle Bay 4", category: "Transport", zone: "Transport Hub" },
  { code: "QR-SEC01", label: "Main Gate & Security Desk", category: "Safety & Ethics", zone: "Main Gate & Security" },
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
