import { hashPassword } from "./utils/security";
import type { BackendModels, IComplaint, ISystemConfig, IUser } from "./models";
import { DEFAULT_NOTIFICATION_TEMPLATES } from "./services/notifications/templateEngine";
import { DEFAULT_CANNED_RESPONSES } from "./services/collab/collabService";
import { DEFAULT_SAVED_ANALYTICS_REPORTS } from "./services/analytics/scheduledReportService";
import { DEFAULT_ROLE_DEFINITIONS } from "./services/security/rbacMatrixService";
import {
  DEFAULT_BUS_ROUTES,
  DEFAULT_HOSTEL_ROOMS,
  DEFAULT_MESS_INSPECTIONS,
  DEFAULT_MESS_MENUS,
  DEFAULT_MESS_RATINGS,
  getDefaultLostFoundItems,
} from "./services/campusServices/campusServicesSeed";
import {
  DEFAULT_FLOOR_PLANS,
  DEFAULT_SENSOR_ALERT_RULES,
  DEFAULT_SPARE_PARTS,
  getDefaultIotDevices,
} from "./services/iot/iotSeed";
import {
  getDefaultErpConnectors,
  getDefaultOutboundWebhooks,
} from "./services/integrations/integrationsSeed";
import {
  DEFAULT_LIFECYCLE_RULES,
  DEFAULT_TENANT_SEED,
} from "./services/scale";
import { DEFAULT_FEATURE_FLAGS } from "./services/release";

function addHoursIso(dateStr: string, hours: number): string {
  const base = Date.parse(dateStr) || Date.now();
  return new Date(base + hours * 3600 * 1000).toISOString();
}

export function getDefaultUsers(): Array<Partial<IUser> & { email: string }> {
  const demoPasswordHash = hashPassword("Password@123");
  return [
    {
      name: "Aarav Sharma",
      email: "student@campus.edu",
      passwordHash: demoPasswordHash,
      role: "Student",
      department: "Computer Science",
      studentOrStaffId: "STU-2026-014",
      phone: "+91-98450-10001",
      whatsapp: "+91-98450-10001",
      isAvailable: true,
    },
    {
      name: "Dr. Kavita Rao",
      email: "faculty@campus.edu",
      passwordHash: demoPasswordHash,
      role: "Faculty",
      department: "Computer Science",
      studentOrStaffId: "FAC-2026-009",
      phone: "+91-98450-10002",
      whatsapp: "+91-98450-10002",
      isAvailable: true,
    },
    {
      name: "Vikram Menon (Hostel Manager)",
      email: "coord@campus.edu",
      passwordHash: demoPasswordHash,
      role: "Department Coordinator",
      department: "Hostel & Residential",
      studentOrStaffId: "STAFF-2026-021",
      phone: "+91-98450-10003",
      whatsapp: "+91-98450-10003",
      isAvailable: true,
      skills: ["hostel", "plumbing", "water", "geyser", "electrical", "sanitation", "mess", "pipe"],
      shiftHours: { startHour: 7, endHour: 21, timezone: "Asia/Kolkata" },
      onLeave: false,
      maxCapacity: 12,
    },
    {
      name: "Suresh Babu (IT Support Desk)",
      email: "itcoord@campus.edu",
      passwordHash: demoPasswordHash,
      role: "Department Coordinator",
      department: "IT & Network Services",
      studentOrStaffId: "STAFF-2026-022",
      phone: "+91-98450-10004",
      whatsapp: "+91-98450-10004",
      isAvailable: true,
      skills: ["wifi", "wi-fi", "network", "dhcp", "router", "projector", "hdmi", "computer", "portal"],
      shiftHours: { startHour: 8, endHour: 20, timezone: "Asia/Kolkata" },
      onLeave: false,
      maxCapacity: 10,
    },
    {
      name: "Prof. Raghavendra Kulkarni",
      email: "hod@campus.edu",
      passwordHash: demoPasswordHash,
      role: "HOD",
      department: "IT & Network Services",
      studentOrStaffId: "HOD-2026-003",
      phone: "+91-98450-10005",
      whatsapp: "+91-98450-10005",
      isAvailable: true,
      skills: ["classroom", "academic", "it", "wifi", "escalation", "library", "budget"],
      shiftHours: { startHour: 9, endHour: 18, timezone: "Asia/Kolkata" },
      onLeave: false,
      maxCapacity: 8,
    },
    {
      name: "Adithya M (System Admin)",
      email: "admin@campus.edu",
      passwordHash: demoPasswordHash,
      role: "Administrator",
      department: "Central Administration",
      campusId: "MAIN-BLR",
      studentOrStaffId: "ADM-2026-001",
      phone: "+91-98450-10000",
      whatsapp: "+91-98450-10000",
      isAvailable: true,
      skills: ["safety", "security", "transport", "canteen", "administration", "emergency", "policy"],
      shiftHours: { startHour: 0, endHour: 23, timezone: "Asia/Kolkata" },
      onLeave: false,
      maxCapacity: 15,
    },
    {
      name: "Chancellor Office (Super Admin)",
      email: "superadmin@campus.edu",
      passwordHash: demoPasswordHash,
      role: "Super Administrator",
      department: "Multi-Campus Governance",
      campusId: "MAIN-BLR",
      studentOrStaffId: "SUP-2026-001",
      phone: "+91-98450-10099",
      whatsapp: "+91-98450-10099",
      isAvailable: true,
    },
    {
      name: "Dr. Meenakshi Iyer (Chief Warden)",
      email: "warden@campus.edu",
      passwordHash: demoPasswordHash,
      role: "Warden",
      department: "Hostel & Residential",
      campusId: "MAIN-BLR",
      studentOrStaffId: "WRD-2026-001",
      phone: "+91-98450-10077",
      whatsapp: "+91-98450-10077",
      isAvailable: true,
    },
    {
      name: "Prof. Ananya Deshmukh (Statutory Cell Chair)",
      email: "committee@campus.edu",
      passwordHash: demoPasswordHash,
      role: "Statutory Committee",
      department: "Anti-Ragging / ICC / SC-ST Cell",
      campusId: "MAIN-BLR",
      studentOrStaffId: "STC-2026-001",
      phone: "+91-98450-10088",
      whatsapp: "+91-98450-10088",
      isAvailable: true,
    },
  ];
}

export const DEFAULT_SYSTEM_CONFIG: ISystemConfig = {
  key: "default",
  categories: [
    "Hostel",
    "Transport",
    "Library",
    "Canteen",
    "Classroom",
    "IT & Wi-Fi",
    "Administration",
    "Safety & Ethics",
    "Other",
  ],
  priorities: ["High", "Medium", "Low"],
  workflowStages: ["Pending", "In Progress", "Escalated", "Resolved"],
  departments: [
    {
      name: "Hostel & Residential",
      category: "Hostel",
      coordinator: "Hostel Manager",
      hod: "Chief Warden",
      zone: "Hostel Block B",
    },
    {
      name: "Campus Transport",
      category: "Transport",
      coordinator: "Transport Manager",
      hod: "Operations Head",
      zone: "Transport Hub",
    },
    {
      name: "Central Library",
      category: "Library",
      coordinator: "Librarian",
      hod: "Dean Academics",
      zone: "Central Library",
    },
    {
      name: "Food & Catering",
      category: "Canteen",
      coordinator: "Canteen Manager",
      hod: "Campus Services Head",
      zone: "Main Food Court",
    },
    {
      name: "Academic Facilities",
      category: "Classroom",
      coordinator: "Technical Staff",
      hod: "Prof. Raghavendra Kulkarni",
      zone: "Academic Block A",
    },
    {
      name: "IT & Network Services",
      category: "IT & Wi-Fi",
      coordinator: "IT Support Desk",
      hod: "Prof. Raghavendra Kulkarni",
      zone: "IT & Network Center",
    },
    {
      name: "Administration & Exam Cell",
      category: "Administration",
      coordinator: "Admin Officer",
      hod: "Registrar",
      zone: "Admin Block",
    },
    {
      name: "Campus Safety & Grievance Cell",
      category: "Safety & Ethics",
      coordinator: "Chief Safety Officer",
      hod: "Dean Student Welfare",
      zone: "Main Gate & Security",
    },
  ],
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
    emailWebhookUrl: "",
    smsGatewayUrl: "",
    whatsappWebhookUrl: "",
  },
  erpIntegration: {
    enabled: true,
    providerName: "CampusSIS / Institutional ERP",
    endpointUrl: "https://erp.campus.edu/api/v1/sync",
    emailService: "Institutional SMTP / Google Workspace",
    lastSyncAt: "2026-12-05T06:00:00.000Z",
    syncedRecords: 1420,
  },
  aiSettings: {
    allowExternalAi: false,
    piiMaskingEnabled: true,
    ragEnabled: true,
    preferredProvider: "local",
    maxContextDocs: 4,
  },
};

export const DEFAULT_KB_ARTICLES = [
  {
    title: "Campus Wi-Fi disconnects frequently or fails DHCP login",
    title_kn: "ಕ್ಯಾಂಪಸ್ ವೈ-ಫೈ ಪದೇ ಪದೇ ಕಡಿತಗೊಳ್ಳುವುದು ಅಥವಾ ಲಾಗಿನ್ ವಿಫಲವಾಗುವುದು",
    category: "IT & Wi-Fi",
    tags: ["wifi", "wi-fi", "network", "dhcp", "disconnect", "library", "portal"],
    summary:
      "Reset your saved CampusNet profile, disable Private MAC rotation for CampusNet SSID, and renew DHCP lease before reporting an Access Point fault.",
    summary_kn:
      "ದೂರು ಸಲ್ಲಿಸುವ ಮೊದಲು CampusNet ಪ್ರೊಫೈಲ್ ಮರುಹೊಂದಿಸಿ ಮತ್ತು Private MAC ವಿಳಾಸವನ್ನು ಆಫ್ ಮಾಡಿ.",
    steps: [
      "Forget the 'CampusNet-5G' Wi-Fi network in device settings.",
      "Disable 'Private Wi-Fi Address / Randomized MAC' for CampusNet only.",
      "Reconnect using your institutional email and ERP portal password.",
      "If drops persist in a specific floor/zone, submit a ticket with the AP room number.",
    ],
    helpfulCount: 34,
  },
  {
    title: "Classroom Projector shows No Signal or Yellow/Pink Tint",
    title_kn: "ತರಗತಿ ಪ್ರೊಜೆಕ್ಟರ್ ಸಿಗ್ನಲ್ ಇಲ್ಲದಿರುವುದು ಅಥವಾ ಬಣ್ಣದ ದೋಷ",
    category: "Classroom",
    tags: ["projector", "hdmi", "lectern", "display", "classroom", "tint"],
    summary:
      "Check the lectern input switcher (HDMI-1 vs VGA) and press Win+P (Duplicate) on Windows laptops before calling Technical Staff.",
    summary_kn:
      "ಲೆಕ್ಟರ್ನ್ ಇನ್‌ಪುಟ್ ಸ್ವಿಚ್ (HDMI-1) ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಲ್ಯಾಪ್‌ಟಾಪ್‌ನಲ್ಲಿ Win+P ಒತ್ತಿರಿ.",
    steps: [
      "Verify the wall/lectern switcher LED is set to HDMI-1.",
      "Reseat both ends of the HDMI cable firmly.",
      "Press Win+P (or Display Settings on macOS) and select Duplicate/Mirror.",
      "If cable pins are loose or lamp color flickers, log a Classroom ticket.",
    ],
    helpfulCount: 28,
  },
  {
    title: "Hostel Hot Water Geyser or Plumbing Maintenance Request",
    title_kn: "ಹಾಸ್ಟೆಲ್ ಬಿಸಿ ನೀರಿನ ಗೀಸರ್ ಅಥವಾ ಪ್ಲಂಬಿಂಗ್ ದುರಸ್ತಿ",
    category: "Hostel",
    tags: ["hostel", "geyser", "hot water", "plumbing", "bathroom", "leak"],
    summary:
      "Ensure the corridor MCB breaker for the wing geyser is switched ON (timed 6 AM–9 AM and 6 PM–9 PM) before submitting an urgent maintenance ticket.",
    summary_kn:
      "ಬೆಳಿಗ್ಗೆ 6–9 ಮತ್ತು ಸಂಜೆ 6–9 ಗಂಟೆಯ ಸಮಯದಲ್ಲಿ MCB ಸ್ವಿಚ್ ಆನ್ ಆಗಿದೆಯೇ ಎಂದು ಖಚಿತಪಡಿಸಿಕೊಳ್ಳಿ.",
    steps: [
      "Check if the wing geyser timer window (6–9 AM / 6–9 PM) is active.",
      "Inspect the bathroom wall indicator switch.",
      "If there is water leakage, electrical tripping, or loud noise, submit a High-priority Hostel ticket with your Block and Room number.",
    ],
    helpfulCount: 41,
  },
  {
    title: "Shuttle Bus Route Timings & Real-Time Delay Reporting",
    title_kn: "ಶಟಲ್ ಬಸ್ ಮಾರ್ಗದ ಸಮಯ ಮತ್ತು ವಿಳಂಬ ವರದಿ",
    category: "Transport",
    tags: ["bus", "shuttle", "transport", "route", "late", "delay"],
    summary:
      "View revised morning peak schedules and report chronic route delays (>15 min) with Route Number and boarding stop.",
    summary_kn:
      "ಬಸ್ ಮಾರ್ಗ ಸಂಖ್ಯೆ ಮತ್ತು ನಿಲ್ದಾಣದೊಂದಿಗೆ 15 ನಿಮಿಷಕ್ಕಿಂತ ಹೆಚ್ಚಿನ ವಿಳಂಬವನ್ನು ವರದಿ ಮಾಡಿ.",
    steps: [
      "Check the Transport Hub noticeboard for exam-week route adjustments.",
      "Arrive at the pickup bay 5 minutes prior to departure.",
      "Log a Transport complaint with the Route number and exact arrival time if delayed over 15 minutes.",
    ],
    helpfulCount: 19,
  },
  {
    title: "How to Submit an Anonymous Sensitive or Safety Grievance",
    title_kn: "ಸೂಕ್ಷ್ಮ ಅಥವಾ ಸುರಕ್ಷತಾ ದೂರುಗಳನ್ನು ಅನಾಮಧೇಯವಾಗಿ ಸಲ್ಲಿಸುವುದು ಹೇಗೆ",
    category: "Safety & Ethics",
    tags: ["anonymous", "safety", "harassment", "ragging", "privacy", "security"],
    summary:
      "Enable 'Submit Anonymously' in the complaint form. Your name, ID, and email are masked from department staff while giving you a private tracking token.",
    summary_kn:
      "ದೂರು ಫಾರ್ಮ್‌ನಲ್ಲಿ 'ಅನಾಮಧೇಯವಾಗಿ ಸಲ್ಲಿಸಿ' ಆಯ್ಕೆಮಾಡಿ; ನಿಮ್ಮ ಗುರುತನ್ನು ಗೌಪ್ಯವಾಗಿಡಲಾಗುತ್ತದೆ.",
    steps: [
      "Click 'Submit Complaint' and toggle 'Submit Anonymously'.",
      "Select 'Safety & Ethics' (or the relevant category) and describe the incident.",
      "Save your generated Ticket ID & QR code to track updates privately without revealing your identity.",
    ],
    helpfulCount: 52,
  },
];

export function getDefaultComplaints(): Array<Partial<IComplaint> & { complaint_id: string }> {
  return [
    {
      complaint_id: "C001",
      tracking_token: "TRK-8841A",
      reporter_role: "Student",
      is_anonymous: false,
      student_name: "Aarav Sharma",
      student_id: "STU-2026-014",
      student_email: "student@campus.edu",
      student_phone: "+91-98450-10001",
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
      resolution_date: null,
      sla_hours: 24,
      sla_due_at: addHoursIso("2026-12-01T09:15:00.000Z", 24),
      is_overdue: true,
      sla_reminded: true,
      ai_classification: {
        suggestedCategory: "Hostel",
        confidence: 94,
        keywords: ["geyser", "hot water", "bathroom", "exhaust"],
      },
      reopen_count: 0,
      upvote_count: 3,
      upvoted_by: ["student@campus.edu"],
      approval: { required: false, status: "None" },
      history: [
        {
          action: "Submitted",
          status: "Pending",
          note: "Logged under Hostel & Residential (Priority score 48/125).",
          actor: "Aarav Sharma",
          timestamp: "2026-12-01T09:15:00.000Z",
        },
        {
          action: "Status changed: Pending → In Progress",
          status: "In Progress",
          note: "Plumbing & electrical technician scheduled for inspection.",
          actor: "Vikram Menon (Hostel Manager)",
          timestamp: "2026-12-02T11:30:00.000Z",
        },
      ],
      comments: [
        {
          author: "Vikram Menon (Hostel Manager)",
          role: "Department Coordinator",
          message: "Technician inspected the heating element; replacement coil ordered.",
          created_at: "2026-12-02T14:20:00.000Z",
        },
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
      resolution_date: null,
      sla_hours: 24,
      sla_due_at: addHoursIso("2026-12-02T10:00:00.000Z", 24),
      is_overdue: true,
      sla_reminded: true,
      ai_classification: {
        suggestedCategory: "IT & Wi-Fi",
        confidence: 96,
        keywords: ["wi-fi", "portal", "journal"],
      },
      feedback: "Escalated to core network team for access point firmware upgrade.",
      reopen_count: 0,
      upvote_count: 11,
      approval: {
        required: true,
        status: "Pending HOD Approval",
        requestedBy: "Suresh Babu (IT Support Desk)",
        targetDepartment: "IT & Network Services",
        note: "Requires hardware replacement approval for 3 enterprise AP units.",
        updatedAt: "2026-12-03T16:15:00.000Z",
      },
      history: [
        {
          action: "Submitted",
          status: "Pending",
          note: "Logged under IT & Network Services.",
          actor: "Priya Nair",
          timestamp: "2026-12-02T10:00:00.000Z",
        },
        {
          action: "Escalated & Approval Requested",
          status: "Escalated",
          note: "HOD hardware replacement approval requested.",
          actor: "Suresh Babu (IT Support Desk)",
          timestamp: "2026-12-03T16:15:00.000Z",
        },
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
      resolution_date: null,
      sla_hours: 72,
      sla_due_at: addHoursIso("2026-12-04T08:50:00.000Z", 72),
      is_overdue: false,
      ai_classification: {
        suggestedCategory: "Transport",
        confidence: 92,
        keywords: ["shuttle", "bus", "route", "late"],
      },
      upvote_count: 7,
      approval: { required: false, status: "None" },
      history: [
        {
          action: "Submitted",
          status: "Pending",
          note: "Logged under Campus Transport.",
          actor: "Rohan Verma",
          timestamp: "2026-12-04T08:50:00.000Z",
        },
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
      resolution_date: "2026-11-30",
      sla_hours: 72,
      sla_due_at: addHoursIso("2026-11-28T11:00:00.000Z", 72),
      is_overdue: false,
      ai_classification: {
        suggestedCategory: "Classroom",
        confidence: 95,
        keywords: ["projector", "hdmi", "lectern"],
      },
      feedback: "Replaced faulty HDMI coupler and recalibrated projector color wheel.",
      rating: 5,
      survey: {
        overall: 5,
        speed: 5,
        quality: 5,
        courtesy: 5,
        comment: "Fixed swiftly before Monday's morning seminar.",
        submittedAt: "2026-12-01T09:05:00.000Z",
      },
      upvote_count: 2,
      approval: { required: false, status: "None" },
      history: [
        {
          action: "Submitted",
          status: "Pending",
          note: "Logged under Academic Facilities.",
          actor: "Dr. Kavita Rao",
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
          author: "Dr. Kavita Rao",
          role: "Faculty",
          message: "Works great now, thank you!",
          created_at: "2026-12-01T09:00:00.000Z",
        },
      ],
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
      resolution_date: "2026-12-01",
      sla_hours: 120,
      sla_due_at: addHoursIso("2026-11-29T13:15:00.000Z", 120),
      is_overdue: false,
      ai_classification: {
        suggestedCategory: "Canteen",
        confidence: 90,
        keywords: ["dispenser", "drinking water"],
      },
      feedback: "RO cartridge replaced and dispenser sanitized.",
      rating: 4,
      survey: {
        overall: 4,
        speed: 4,
        quality: 5,
        courtesy: 4,
        comment: "Clean water restored.",
        submittedAt: "2026-12-01T14:00:00.000Z",
      },
      upvote_count: 4,
      approval: { required: false, status: "None" },
      history: [
        {
          action: "Submitted",
          status: "Pending",
          note: "Logged under Food & Catering.",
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
      resolution_date: null,
      sla_hours: 24,
      sla_due_at: addHoursIso("2026-12-05T07:45:00.000Z", 24),
      is_overdue: false,
      ai_classification: {
        suggestedCategory: "Safety & Ethics",
        confidence: 95,
        keywords: ["sparking", "safety", "lighting"],
      },
      upvote_count: 5,
      approval: { required: false, status: "None" },
      history: [
        {
          action: "Submitted (Anonymous)",
          status: "Pending",
          note: "Identity protected under anonymous grievance privacy policy.",
          actor: "Anonymous Reporter",
          timestamp: "2026-12-05T07:45:00.000Z",
        },
      ],
      comments: [],
    },
    {
      complaint_id: "C007",
      tracking_token: "TRK-7712G",
      reporter_role: "Student",
      is_anonymous: false,
      student_name: "Aarav Sharma",
      student_id: "STU-2026-014",
      student_email: "student@campus.edu",
      category: "IT & Wi-Fi",
      department: "IT & Network Services",
      campus_zone: "IT & Network Center",
      location: "Hostel Block B · 2nd Floor",
      description:
        "Hostel Wi-Fi portal times out during evening assignment uploads and disconnects SSH sessions every few minutes.",
      urgency: 4,
      severity: 3,
      impact: 4,
      priority_score: 48,
      priority: "High",
      status: "In Progress",
      assigned_to: "Suresh Babu (IT Support Desk)",
      date_submitted: "2026-12-04",
      resolution_date: null,
      sla_hours: 24,
      sla_due_at: addHoursIso("2026-12-04T19:00:00.000Z", 24),
      is_overdue: false,
      ai_classification: {
        suggestedCategory: "IT & Wi-Fi",
        confidence: 93,
        keywords: ["wifi", "portal", "disconnect"],
      },
      upvote_count: 6,
      approval: { required: false, status: "None" },
      history: [
        {
          action: "Submitted",
          status: "Pending",
          note: "Auto-balanced to Suresh Babu (IT Support Desk).",
          actor: "Aarav Sharma",
          timestamp: "2026-12-04T19:00:00.000Z",
        },
        {
          action: "Status changed: Pending → In Progress",
          status: "In Progress",
          note: "Inspecting floor 2 switch logs.",
          actor: "Suresh Babu (IT Support Desk)",
          timestamp: "2026-12-05T08:30:00.000Z",
        },
      ],
      comments: [],
    },
  ];
}

export async function ensureSeedData(
  models: BackendModels,
  { force = false }: { force?: boolean } = {}
): Promise<void> {
  const {
    User,
    Complaint,
    KnowledgeArticle,
    SystemConfig,
    NotificationLog,
    AuditLog,
    Appointment,
    CampusAsset,
    BudgetEntry,
    PollSuggestion,
    TriageRule,
    NotificationTemplate,
    CannedResponse,
    SavedAnalyticsReport,
    RoleDefinition,
    HostelRoom,
    MessMenuItem,
    MessMealRating,
    MessHygieneInspection,
    BusRoute,
    LostFoundItem,
    IotDevice,
    SensorAlertRule,
    SparePart,
    FloorPlan,
  } = models;

  const existingConfig = await SystemConfig.findOne({ key: "default" }).lean();
  if (!existingConfig) {
    await SystemConfig.create(DEFAULT_SYSTEM_CONFIG);
  }

  const userCount = await User.countDocuments();
  if (userCount === 0 || force) {
    for (const u of getDefaultUsers()) {
      const exists = await User.findOne({ email: u.email }).lean();
      if (!exists) {
        await User.create(u);
      }
    }
  }

  const kbCount = await KnowledgeArticle.countDocuments();
  if (kbCount === 0 || force) {
    for (const kb of DEFAULT_KB_ARTICLES) {
      const exists = await KnowledgeArticle.findOne({ title: kb.title }).lean();
      if (!exists) {
        await KnowledgeArticle.create(kb);
      }
    }
  }

  const complaintCount = await Complaint.countDocuments();
  if (complaintCount === 0 || force) {
    for (const c of getDefaultComplaints()) {
      const exists = await Complaint.findOne({
        complaint_id: c.complaint_id,
      }).lean();
      if (!exists) {
        await Complaint.create(c);
      }
    }
  }

  const notifCount = await NotificationLog.countDocuments();
  if (notifCount === 0) {
    await NotificationLog.create([
      {
        recipientRole: "Department Coordinator",
        recipientEmail: "coord@campus.edu",
        recipientPhone: "+91-98450-10003",
        channel: "Email",
        event: "SLA_OVERDUE",
        ticketId: "C001",
        subject: "SLA Overdue Alert: C001 (Hostel)",
        message: "Ticket C001 has exceeded its 24h SLA deadline.",
        status: "Delivered",
        read: false,
      },
      {
        recipientRole: "HOD",
        recipientEmail: "hod@campus.edu",
        recipientPhone: "+91-98450-10005",
        channel: "WhatsApp",
        event: "APPROVAL_REQUESTED",
        ticketId: "C002",
        subject: "HOD Approval Needed: C002 (IT & Wi-Fi)",
        message: "Hardware replacement approval requested by IT Support Desk.",
        status: "Queued (Sandbox)",
        read: false,
      },
    ]);
  }

  const auditCount = await AuditLog.countDocuments();
  if (auditCount === 0) {
    await AuditLog.create({
      actorEmail: "system@campus.edu",
      actorRole: "Administrator",
      action: "SYSTEM_INITIALIZED",
      targetType: "System",
      targetId: "CMS-v4",
      details: "Seeded default RBAC accounts, SLA rules, KB articles, governance assets, and campus tickets.",
    });
  }

  if (Appointment && (await Appointment.countDocuments()) === 0) {
    await Appointment.create([
      {
        ticketId: "C002",
        studentName: "Aarav Sharma",
        studentEmail: "student@campus.edu",
        officerName: "Prof. Raghavendra Kulkarni",
        officerRole: "HOD",
        department: "IT & Network Services",
        scheduledDate: "2026-12-08",
        timeSlot: "11:00 AM",
        mode: "In-Person",
        status: "Scheduled",
        agenda: "Review recurring Wi-Fi packet loss in Central Library 2nd floor",
        minutes: "Initial RF interference scan requested.",
        actionItems: ["Inspect Switch SW-LIB-02", "Allocate temporary backup AP"],
      },
    ]);
  }

  if (CampusAsset && (await CampusAsset.countDocuments()) === 0) {
    await CampusAsset.create([
      {
        assetCode: "AST-WIFI-204",
        name: "Cisco Catalyst 9200 Switch & AP",
        category: "IT & Wi-Fi",
        department: "IT & Network Services",
        location: "Central Library 2nd Floor",
        zone: "Central Library",
        warrantyUntil: "2028-09-30",
        status: "Needs Service",
        lastMaintainedAt: "2026-09-12",
        nextServiceAt: "2026-12-10",
        repairCostTotal: 4500,
      },
      {
        assetCode: "AST-GEY-108",
        name: "Racold Commercial Water Heater 50L",
        category: "Hostel",
        department: "Hostel & Residential",
        location: "Hostel Block B · Wing 2",
        zone: "Hostel Block B",
        warrantyUntil: "2027-06-15",
        status: "Under Repair",
        lastMaintainedAt: "2026-08-01",
        nextServiceAt: "2026-12-07",
        repairCostTotal: 3200,
      },
      {
        assetCode: "AST-PROJ-302",
        name: "Epson EB-X51 Smart Classroom Projector",
        category: "Classroom",
        department: "Academic Facilities",
        location: "Lecture Hall 302",
        zone: "Academic Block A",
        warrantyUntil: "2029-01-20",
        status: "Operational",
        lastMaintainedAt: "2026-11-18",
        nextServiceAt: "2027-02-18",
        repairCostTotal: 1800,
      },
    ]);
  }

  if (BudgetEntry && (await BudgetEntry.countDocuments()) === 0) {
    await BudgetEntry.create([
      {
        department: "Hostel & Residential",
        fiscalYear: "2026-27",
        allocatedAmount: 250000,
        spentAmount: 68500,
        ticketId: "C001",
        description: "Plumbing valves & geyser element replacement allocation",
        approvedBy: "Adithya M (System Admin)",
        eSignatureHash: "ESIG-9A41C2B0",
      },
      {
        department: "IT & Network Services",
        fiscalYear: "2026-27",
        allocatedAmount: 420000,
        spentAmount: 145000,
        ticketId: "C002",
        description: "Library Wi-Fi 6 access point expansion & switch PoE upgrade",
        approvedBy: "Prof. Raghavendra Kulkarni",
        eSignatureHash: "ESIG-4F82D901",
      },
    ]);
  }

  if (PollSuggestion && (await PollSuggestion.countDocuments()) === 0) {
    await PollSuggestion.create([
      {
        type: "poll",
        title: "Preferred Extended Reading Hall Hours Before End-Sem Exams?",
        description: "Help Central Library schedule staff shifts & power backup effectively.",
        category: "Library",
        options: [
          { label: "Until 11:30 PM", votes: 42 },
          { label: "Until 1:00 AM", votes: 89 },
          { label: "24x7 During Exam Week", votes: 134 },
        ],
        status: "Open",
        authorName: "Central Library Committee",
      },
      {
        type: "suggestion",
        title: "Install Solar Phone & Laptop Charging Benches near Food Court",
        description: "Reduces congestion inside reading rooms and supports outdoor study.",
        category: "Classroom",
        upvotes: 64,
        status: "Planned",
        authorName: "Aarav Sharma",
      },
    ]);
  }

  if (TriageRule && (await TriageRule.countDocuments()) === 0) {
    await TriageRule.create([
      {
        rule_id: "RULE-001",
        name: "Safety & Emergency Auto-Escalation",
        description: "Automatically escalate Safety & Ethics or Emergency SOS tickets to Administrator with High priority.",
        enabled: true,
        priorityOrder: 1,
        matchMode: "ANY",
        conditions: [
          { field: "category", operator: "equals", value: "Safety & Ethics" },
          { field: "is_emergency", operator: "equals", value: true },
        ],
        actions: {
          setPriority: "High",
          escalate: true,
          assignTo: "Adithya M (System Admin)",
          notifyRole: "Administrator",
          addTag: "safety-priority",
        },
        createdBy: "Adithya M (System Admin)",
      },
      {
        rule_id: "RULE-002",
        name: "Library & Campus Wi-Fi Fast-Track",
        description: "Route IT & Wi-Fi complaints mentioning Wi-Fi or router directly to IT Support Desk.",
        enabled: true,
        priorityOrder: 2,
        matchMode: "ALL",
        conditions: [
          { field: "category", operator: "equals", value: "IT & Wi-Fi" },
          { field: "description", operator: "contains", value: "wi-fi" },
        ],
        actions: {
          assignTo: "Suresh Babu (IT Support Desk)",
          setDepartment: "IT & Network Services",
          addTag: "network-fasttrack",
        },
        createdBy: "Adithya M (System Admin)",
      },
      {
        rule_id: "RULE-003",
        name: "High-Impact Hostel Utility Burst",
        description: "Boost Hostel complaints with 3+ Me-Too upvotes to High priority and alert HOD.",
        enabled: true,
        priorityOrder: 3,
        matchMode: "ALL",
        conditions: [
          { field: "category", operator: "equals", value: "Hostel" },
          { field: "upvote_count", operator: "gte", value: 3 },
        ],
        actions: {
          setPriority: "High",
          assignTo: "Vikram Menon (Hostel Manager)",
          notifyRole: "HOD",
          addTag: "hostel-surge",
        },
        createdBy: "Adithya M (System Admin)",
      },
    ]);
  }

  if (NotificationTemplate && (await NotificationTemplate.countDocuments()) === 0) {
    await NotificationTemplate.create(DEFAULT_NOTIFICATION_TEMPLATES);
  }

  if (CannedResponse && (await CannedResponse.countDocuments()) === 0) {
    await CannedResponse.create(DEFAULT_CANNED_RESPONSES);
  }

  if (SavedAnalyticsReport && (await SavedAnalyticsReport.countDocuments()) === 0) {
    await SavedAnalyticsReport.create(DEFAULT_SAVED_ANALYTICS_REPORTS);
  }

  if (RoleDefinition && (await RoleDefinition.countDocuments()) === 0) {
    await RoleDefinition.create(DEFAULT_ROLE_DEFINITIONS);
  }

  if (HostelRoom && (await HostelRoom.countDocuments()) === 0) {
    await HostelRoom.create(DEFAULT_HOSTEL_ROOMS);
  }

  if (MessMenuItem && (await MessMenuItem.countDocuments()) === 0) {
    await MessMenuItem.create(DEFAULT_MESS_MENUS);
  }

  if (MessMealRating && (await MessMealRating.countDocuments()) === 0) {
    await MessMealRating.create(DEFAULT_MESS_RATINGS);
  }

  if (MessHygieneInspection && (await MessHygieneInspection.countDocuments()) === 0) {
    await MessHygieneInspection.create(DEFAULT_MESS_INSPECTIONS);
  }

  if (BusRoute && (await BusRoute.countDocuments()) === 0) {
    await BusRoute.create(DEFAULT_BUS_ROUTES);
  }

  if (LostFoundItem && (await LostFoundItem.countDocuments()) === 0) {
    await LostFoundItem.create(getDefaultLostFoundItems());
  }

  if (IotDevice && (await IotDevice.countDocuments()) === 0) {
    await IotDevice.create(getDefaultIotDevices());
  }

  if (SensorAlertRule && (await SensorAlertRule.countDocuments()) === 0) {
    await SensorAlertRule.create(DEFAULT_SENSOR_ALERT_RULES);
  }

  if (SparePart && (await SparePart.countDocuments()) === 0) {
    await SparePart.create(DEFAULT_SPARE_PARTS);
  }

  if (FloorPlan && (await FloorPlan.countDocuments()) === 0) {
    await FloorPlan.create(DEFAULT_FLOOR_PLANS);
  }

  if (models.ErpConnector && (await models.ErpConnector.countDocuments()) === 0) {
    await models.ErpConnector.create(getDefaultErpConnectors());
  }

  if (models.OutboundWebhook && (await models.OutboundWebhook.countDocuments()) === 0) {
    await models.OutboundWebhook.create(getDefaultOutboundWebhooks());
  }

  if (models.Tenant && (await models.Tenant.countDocuments()) === 0) {
    await models.Tenant.create(DEFAULT_TENANT_SEED);
  }

  if (models.StorageLifecycleRule && (await models.StorageLifecycleRule.countDocuments()) === 0) {
    await models.StorageLifecycleRule.create(DEFAULT_LIFECYCLE_RULES);
  }

  if (models.FeatureFlag && (await models.FeatureFlag.countDocuments()) === 0) {
    await models.FeatureFlag.create(DEFAULT_FEATURE_FLAGS);
  }
}
