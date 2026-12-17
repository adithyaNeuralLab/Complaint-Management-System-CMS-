export interface CampusPolicyDoc {
  policyId: string;
  title: string;
  category: string;
  content: string;
}

export const CAMPUS_POLICY_DOCUMENTS: CampusPolicyDoc[] = [
  {
    policyId: "POL-SLA-001",
    title: "Campus Grievance SLA & Working-Day Escalation Policy",
    category: "Administration",
    content:
      "Standard SLA resolution timelines follow campus working days (Monday–Friday excluding declared campus holidays): High priority complaints must be resolved within 24 working hours, Medium priority within 72 working hours, and Low priority within 120 working hours. Emergency SOS incidents carry a strict 1-hour response SLA. Overdue tickets automatically escalate in 3 tiers: Level 1 alerts the Department Coordinator, Level 2 escalates to the HOD after 12 overdue hours, and Level 3 escalates to the Administrator after 36 overdue hours.",
  },
  {
    policyId: "POL-HOSTEL-002",
    title: "Hostel Maintenance, Water, Electricity & Mess Hygiene Policy",
    category: "Hostel",
    content:
      "Hostel utility complaints including hot water geysers, plumbing leaks, electrical outages, and bathroom exhaust faults are inspected within 12 hours by Hostel Maintenance. Students reporting urgent safety or water-supply outages receive temporary room or utility alternatives while parts are replaced. Mess and canteen hygiene issues trigger a joint inspection by the Canteen Manager and Food Safety Committee within 24 hours.",
  },
  {
    policyId: "POL-PRIVACY-003",
    title: "Confidential Grievance, Anonymous Reporting & Parent Consent Policy",
    category: "Safety & Ethics",
    content:
      "Students may submit anonymous complaints using a QR tracking token (TRK-XXXXXX) without exposing identity to staff. Confidential grievances (harassment, ragging, mental health, or ethics) are strictly restricted to the reporter, assigned officer, HOD, and Administrators. Parent or guardian visibility requires explicit student consent via a revocable PAR-XXXX code issued from the ticket details view.",
  },
  {
    policyId: "POL-IT-004",
    title: "Campus Network, Wi-Fi Access Points & Classroom AV Support Policy",
    category: "IT & Wi-Fi",
    content:
      "IT & Network Services maintains CampusNet-5G Wi-Fi across libraries, academic blocks, and hostels. Students should forget/rejoin CampusNet-5G and disable randomized MAC addresses before filing a fault. Recurring Access Point drops or projector/HDMI defects in lecture halls are serviced by IT Support Desk and Academic Technical Staff prior to scheduled exams.",
  },
  {
    policyId: "POL-APPEAL-005",
    title: "Ticket Reopen, Satisfaction Survey & NAAC/IQAC Governance Policy",
    category: "Administration",
    content:
      "After a complaint is marked Resolved, students receive a multi-criteria satisfaction survey (overall, speed, quality, courtesy). If the underlying issue persists, students can reopen the ticket with a reason; reopened complaints return to Pending and are flagged for HOD review. All closure records feed into institutional NAAC, NBA, and IQAC quality compliance audits.",
  },
];
