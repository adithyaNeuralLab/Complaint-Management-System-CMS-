import type { IAssignmentExplanation, IAssignmentFactor, IComplaint, IUser } from "../../models";
import { nowIso } from "../complaintHelpers";
import { tokenizeForRag } from "../rag/embeddings";

export interface OfficerCandidate {
  name: string;
  email: string;
  role: string;
  department: string;
  isAvailable: boolean;
  onLeave?: boolean;
  skills?: string[];
  shiftHours?: {
    startHour: number;
    endHour: number;
    timezone?: string;
  };
  maxCapacity?: number;
}

export interface ScoredOfficerResult {
  officer: {
    name: string;
    email: string;
    role: string;
    department: string;
    openLoad: number;
    maxCapacity: number;
    inShift: boolean;
    onLeave: boolean;
    matchedSkills: string[];
  };
  score: number;
  explanation: IAssignmentExplanation;
  runnerUps: Array<{
    name: string;
    email: string;
    score: number;
    openLoad: number;
    maxCapacity: number;
    matchedSkills: string[];
    skippedReason?: string;
  }>;
}

const OFFICER_ROLES = new Set(["Department Coordinator", "HOD", "Administrator", "Super Administrator"]);

const CATEGORY_TO_KEYWORDS: Record<string, string[]> = {
  Hostel: ["hostel", "plumbing", "water", "geyser", "pipe", "electrical", "sanitation", "mess"],
  "IT & Wi-Fi": ["wifi", "wi-fi", "network", "dhcp", "router", "portal", "computer", "it"],
  Classroom: ["classroom", "projector", "hdmi", "bench", "fan", "academic", "lab"],
  Library: ["library", "books", "reading", "wifi", "lamp", "academic"],
  Canteen: ["canteen", "food", "hygiene", "mess", "water"],
  Transport: ["transport", "bus", "shuttle", "route", "driver"],
  "Safety & Ethics": ["safety", "security", "emergency", "harassment", "ragging", "fire"],
  Administration: ["administration", "policy", "exam", "fee", "certificate", "budget"],
};

const CATEGORY_TO_DEPT: Record<string, string> = {
  Hostel: "Hostel & Residential",
  "IT & Wi-Fi": "IT & Network Services",
  Classroom: "Academic Facilities",
  Library: "Central Library",
  Canteen: "Food & Catering",
  Transport: "Campus Transport",
  "Safety & Ethics": "Campus Safety & Grievance Cell",
  Administration: "Central Administration",
};

export function isWithinShift(
  shiftHours: { startHour: number; endHour: number } | undefined,
  currentHour: number
): boolean {
  const start = shiftHours?.startHour ?? 8;
  const end = shiftHours?.endHour ?? 18;
  if (start === 0 && end >= 23) return true;
  if (start <= end) {
    return currentHour >= start && currentHour <= end;
  }
  // Overnight shift wrap-around (e.g., 22 -> 6)
  return currentHour >= start || currentHour <= end;
}

export function selectSmartAssignee(params: {
  complaint: Pick<IComplaint, "category" | "department" | "description" | "location" | "campus_zone">;
  users: Array<Pick<IUser, "name" | "email" | "role" | "department" | "isAvailable" | "onLeave" | "skills" | "shiftHours" | "maxCapacity">>;
  openComplaints: Array<Pick<IComplaint, "assigned_to" | "assigned_user_email" | "status">>;
  currentHour?: number;
}): ScoredOfficerResult | null {
  const officers = params.users.filter((u) => OFFICER_ROLES.has(u.role));
  if (officers.length === 0) return null;

  const hour = params.currentHour ?? new Date().getHours();
  const ticketTokens = new Set([
    ...tokenizeForRag(`${params.complaint.category} ${params.complaint.description} ${params.complaint.location || ""}`),
    ...(CATEGORY_TO_KEYWORDS[params.complaint.category] || []),
  ]);

  const expectedDept =
    params.complaint.department || CATEGORY_TO_DEPT[params.complaint.category] || "";

  const loadByOfficer = new Map<string, number>();
  for (const c of params.openComplaints) {
    if (c.status === "Resolved") continue;
    const keyName = String(c.assigned_to || "").toLowerCase();
    const keyEmail = String(c.assigned_user_email || "").toLowerCase();
    if (keyName) loadByOfficer.set(keyName, (loadByOfficer.get(keyName) || 0) + 1);
    if (keyEmail) loadByOfficer.set(keyEmail, (loadByOfficer.get(keyEmail) || 0) + 1);
  }

  const evaluated = officers.map((u) => {
    const openLoad = Math.max(
      loadByOfficer.get(u.name.toLowerCase()) || 0,
      loadByOfficer.get(u.email.toLowerCase()) || 0
    );
    const maxCapacity = Math.max(1, Number(u.maxCapacity) || 10);
    const onLeave = Boolean(u.onLeave) || u.isAvailable === false;
    const inShift = isWithinShift(u.shiftHours, hour);

    const officerSkills = (u.skills || []).map((s) => s.toLowerCase());
    const matchedSkills = officerSkills.filter((skill) => ticketTokens.has(skill));

    // Weighted scoring (total 100 pts)
    // 1. Skill Match (35 pts)
    const skillRatio =
      officerSkills.length > 0 ? Math.min(1, matchedSkills.length / Math.min(3, officerSkills.length)) : 0;
    const skillPoints = Number((skillRatio * 35).toFixed(1));

    // 2. Department & Frontline Role Alignment (20 pts — prefer frontline Coordinators before HOD/Admin escalation tier)
    const deptMatch =
      expectedDept && u.department.toLowerCase().includes(expectedDept.toLowerCase().split(" ")[0]);
    const deptPoints = deptMatch
      ? u.role === "Department Coordinator"
        ? 20
        : 15
      : u.role === "Administrator"
        ? 8
        : 0;

    // 3. Workload / Capacity Headroom (25 pts)
    const headroomRatio = Math.max(0, 1 - openLoad / maxCapacity);
    const capacityPoints = Number((headroomRatio * 25).toFixed(1));

    // 4. Shift Coverage (20 pts)
    const shiftPoints = inShift ? 20 : 4;

    // Leave / unavailability penalty (-80 pts so on-leave officers are only picked if literally nobody else exists)
    const leavePenalty = onLeave ? -80 : 0;

    const totalScore = Number(
      Math.max(0, Math.min(100, skillPoints + deptPoints + capacityPoints + shiftPoints + leavePenalty)).toFixed(1)
    );

    const factors: IAssignmentFactor[] = [
      {
        factor: "Skill Match",
        weight: 35,
        points: skillPoints,
        detail:
          matchedSkills.length > 0
            ? `Matched skills: ${matchedSkills.slice(0, 5).join(", ")}`
            : "General triage fallback (no direct skill tags matched)",
      },
      {
        factor: "Department Alignment",
        weight: 20,
        points: deptPoints,
        detail: deptMatch
          ? `Aligned with ${u.department}`
          : `Cross-department backup (${u.department})`,
      },
      {
        factor: "Workload & Capacity",
        weight: 25,
        points: capacityPoints,
        detail: `${openLoad}/${maxCapacity} active tickets (${Math.round(headroomRatio * 100)}% headroom)`,
      },
      {
        factor: "Shift & Availability",
        weight: 20,
        points: onLeave ? 0 : shiftPoints,
        detail: onLeave
          ? "Officer currently on leave / unavailable (penalized)"
          : inShift
            ? `On duty (${u.shiftHours?.startHour ?? 8}:00–${u.shiftHours?.endHour ?? 18}:00)`
            : `Off-shift (${u.shiftHours?.startHour ?? 8}:00–${u.shiftHours?.endHour ?? 18}:00)`,
      },
    ];

    return {
      user: u,
      openLoad,
      maxCapacity,
      inShift,
      onLeave,
      matchedSkills,
      score: totalScore,
      factors,
      skippedReason: onLeave
        ? "On leave / unavailable"
        : openLoad >= maxCapacity
          ? "At max capacity"
          : undefined,
    };
  });

  const ranked = [...evaluated].sort((a, b) => b.score - a.score);
  const winner = ranked[0];

  const skillSummary =
    winner.matchedSkills.length > 0
      ? `skills [${winner.matchedSkills.slice(0, 3).join(", ")}]`
      : `${winner.user.department} coverage`;
  const shiftSummary = winner.onLeave
    ? "fallback (all peers unavailable)"
    : winner.inShift
      ? "on active shift"
      : "next available shift";

  const explanation: IAssignmentExplanation = {
    score: winner.score,
    summary: `Assigned to ${winner.user.name} (score ${winner.score}/100): matched ${skillSummary}, workload ${winner.openLoad}/${winner.maxCapacity}, ${shiftSummary}.`,
    factors: winner.factors,
    candidatesEvaluated: ranked.length,
    assignedAt: nowIso(),
  };

  return {
    officer: {
      name: winner.user.name,
      email: winner.user.email,
      role: winner.user.role,
      department: winner.user.department,
      openLoad: winner.openLoad,
      maxCapacity: winner.maxCapacity,
      inShift: winner.inShift,
      onLeave: winner.onLeave,
      matchedSkills: winner.matchedSkills,
    },
    score: winner.score,
    explanation,
    runnerUps: ranked.slice(1, 4).map((r) => ({
      name: r.user.name,
      email: r.user.email,
      score: r.score,
      openLoad: r.openLoad,
      maxCapacity: r.maxCapacity,
      matchedSkills: r.matchedSkills,
      skippedReason: r.skippedReason,
    })),
  };
}
