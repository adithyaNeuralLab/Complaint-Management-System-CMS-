import type { IComplaint, IUser } from "../../models";
import { computeNpsScore } from "./surveyService";

export interface MonthlyTrendPoint {
  month: string; // YYYY-MM
  total: number;
  resolved: number;
  avgCsat: number | null;
  slaCompliancePct: number;
  reopenRatePct: number;
}

export interface OfficerBadge {
  id: "fast_responder" | "top_rated" | "sla_champion" | "zero_reopen";
  label: string;
  description: string;
}

export interface OfficerScorecard {
  officerName: string;
  email: string;
  role: string;
  department: string;
  leaderboardOptIn: boolean;
  totalAssigned: number;
  resolvedCount: number;
  openCount: number;
  avgResolutionHours: number | null;
  avgCsat: number | null;
  npsScore: number | null;
  reopenCount: number;
  reopenRatePct: number;
  slaCompliancePct: number;
  compositeScore: number;
  badges: OfficerBadge[];
  monthlyTrend: MonthlyTrendPoint[];
}

export interface DepartmentScorecard {
  department: string;
  totalTickets: number;
  resolvedCount: number;
  openCount: number;
  avgResolutionHours: number | null;
  avgCsat: number | null;
  npsScore: number | null;
  reopenCount: number;
  reopenRatePct: number;
  slaCompliancePct: number;
  monthlyTrend: MonthlyTrendPoint[];
}

export interface CampusHeroEntry {
  studentName: string;
  department: string;
  fixedReports: number;
  communityUpvotes: number;
  tier: "Campus Trailblazer" | "Community Builder" | "Fix Catalyst";
  recentFixes: Array<{ complaint_id: string; category: string; location: string }>;
}

const STAFF_ROLES = new Set([
  "Department Coordinator",
  "HOD",
  "Administrator",
  "Super Administrator",
]);

function computeResolutionHours(c: IComplaint): number | null {
  if (c.status !== "Resolved" || !c.date_submitted || !c.resolution_date) return null;
  const start = new Date(c.date_submitted).getTime();
  const end = new Date(c.resolution_date).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(1, Math.round(((end - start) / 3_600_000) * 10) / 10);
}

function getMonthKey(dateStr?: string | null): string {
  const s = String(dateStr || "");
  if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
  return new Date().toISOString().slice(0, 7);
}

function buildMonthlyTrend(tickets: IComplaint[]): MonthlyTrendPoint[] {
  const buckets = new Map<string, IComplaint[]>();
  for (const t of tickets) {
    const m = getMonthKey(t.date_submitted);
    const list = buckets.get(m) || [];
    list.push(t);
    buckets.set(m, list);
  }
  const months = Array.from(buckets.keys()).sort().slice(-6);
  return months.map((month) => {
    const items = buckets.get(month) || [];
    const resolved = items.filter((i) => i.status === "Resolved");
    const csats = items
      .map((i) => i.survey?.overall ?? i.rating)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const slaCompliant = items.filter((i) => !i.is_overdue).length;
    const reopened = items.filter((i) => (i.reopen_count || 0) > 0).length;
    const denom = Math.max(1, resolved.length + reopened);

    return {
      month,
      total: items.length,
      resolved: resolved.length,
      avgCsat:
        csats.length > 0
          ? Math.round((csats.reduce((s, n) => s + n, 0) / csats.length) * 100) / 100
          : null,
      slaCompliancePct: items.length > 0 ? Math.round((slaCompliant / items.length) * 100) : 100,
      reopenRatePct: Math.round((reopened / denom) * 100),
    };
  });
}

function computeBadges(metrics: {
  resolvedCount: number;
  totalAssigned: number;
  avgResolutionHours: number | null;
  avgCsat: number | null;
  slaCompliancePct: number;
  reopenRatePct: number;
}): OfficerBadge[] {
  const badges: OfficerBadge[] = [];
  if (metrics.resolvedCount >= 1 && metrics.avgResolutionHours !== null && metrics.avgResolutionHours <= 24) {
    badges.push({
      id: "fast_responder",
      label: "Fast Responder",
      description: "Average ticket resolution time ≤ 24 hours",
    });
  }
  if (metrics.avgCsat !== null && metrics.avgCsat >= 4.5) {
    badges.push({
      id: "top_rated",
      label: "Top Rated",
      description: "Average CSAT rating ≥ 4.5 / 5.0",
    });
  }
  if (metrics.totalAssigned >= 1 && metrics.slaCompliancePct >= 90) {
    badges.push({
      id: "sla_champion",
      label: "SLA Champion",
      description: "SLA compliance rate ≥ 90%",
    });
  }
  if (metrics.resolvedCount >= 1 && metrics.reopenRatePct === 0) {
    badges.push({
      id: "zero_reopen",
      label: "Zero Reopen",
      description: "0% ticket reopen rate on resolved cases",
    });
  }
  return badges;
}

export function computeScorecardsAndRecognition(
  complaints: IComplaint[],
  users: IUser[]
): {
  officerScorecards: OfficerScorecard[];
  departmentScorecards: DepartmentScorecard[];
  optInLeaderboard: OfficerScorecard[];
  campusHeroes: CampusHeroEntry[];
  overallMetrics: {
    totalComplaints: number;
    resolvedCount: number;
    avgCsat: number | null;
    npsScore: number | null;
    overallReopenRatePct: number;
    overallSlaCompliancePct: number;
  };
} {
  const activeTickets = complaints.filter((c) => !c.is_archived);
  const staffUsers = users.filter((u) => STAFF_ROLES.has(u.role));

  // Build Officer Scorecards
  const officerScorecards: OfficerScorecard[] = staffUsers.map((officer) => {
    const owned = activeTickets.filter(
      (c) =>
        (c.assigned_user_email &&
          c.assigned_user_email.toLowerCase() === officer.email.toLowerCase()) ||
        (c.assigned_to &&
          (c.assigned_to.toLowerCase() === officer.name.toLowerCase() ||
            c.assigned_to.toLowerCase().includes(officer.name.split(" ")[0].toLowerCase())))
    );
    const resolved = owned.filter((c) => c.status === "Resolved");
    const openCount = owned.length - resolved.length;
    const resHours = owned
      .map(computeResolutionHours)
      .filter((v): v is number => v !== null);
    const avgResolutionHours =
      resHours.length > 0
        ? Math.round((resHours.reduce((s, n) => s + n, 0) / resHours.length) * 10) / 10
        : null;

    const csats = owned
      .map((c) => c.survey?.overall ?? c.rating)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const avgCsat =
      csats.length > 0
        ? Math.round((csats.reduce((s, n) => s + n, 0) / csats.length) * 100) / 100
        : null;

    const npsValues = owned
      .map((c) => c.survey?.nps)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const npsScore = computeNpsScore(npsValues).npsScore;

    // Count reopens attributed to this officer (either currently assigned or in reopen_history)
    const reopenCount = activeTickets.reduce((sum, c) => {
      const historyHits = (c.reopen_history || []).filter(
        (h) => h.previousOfficer.toLowerCase() === officer.name.toLowerCase()
      ).length;
      if (historyHits > 0) return sum + historyHits;
      const isCurrentlyOwned = owned.includes(c);
      return sum + (isCurrentlyOwned && (c.reopen_count || 0) > 0 ? c.reopen_count : 0);
    }, 0);

    const reopenDenom = Math.max(1, resolved.length + reopenCount);
    const reopenRatePct =
      resolved.length + reopenCount > 0 ? Math.round((reopenCount / reopenDenom) * 100) : 0;

    const slaCompliant = owned.filter((c) => !c.is_overdue).length;
    const slaCompliancePct =
      owned.length > 0 ? Math.round((slaCompliant / owned.length) * 100) : 100;

    const badges = computeBadges({
      resolvedCount: resolved.length,
      totalAssigned: owned.length,
      avgResolutionHours,
      avgCsat,
      slaCompliancePct,
      reopenRatePct,
    });

    const compositeScore = Math.round(
      slaCompliancePct * 0.4 +
        ((avgCsat ?? 4) / 5) * 100 * 0.35 +
        (100 - reopenRatePct) * 0.15 +
        Math.min(10, resolved.length * 2)
    );

    return {
      officerName: officer.name,
      email: officer.email,
      role: officer.role,
      department: officer.department,
      leaderboardOptIn: officer.privacyPreferences?.leaderboardOptIn !== false,
      totalAssigned: owned.length,
      resolvedCount: resolved.length,
      openCount,
      avgResolutionHours,
      avgCsat,
      npsScore,
      reopenCount,
      reopenRatePct,
      slaCompliancePct,
      compositeScore,
      badges,
      monthlyTrend: buildMonthlyTrend(owned),
    };
  });

  officerScorecards.sort((a, b) => b.compositeScore - a.compositeScore);
  const optInLeaderboard = officerScorecards.filter((o) => o.leaderboardOptIn);

  // Build Department Scorecards
  const deptMap = new Map<string, IComplaint[]>();
  for (const c of activeTickets) {
    const dept = c.department || "General";
    const list = deptMap.get(dept) || [];
    list.push(c);
    deptMap.set(dept, list);
  }

  const departmentScorecards: DepartmentScorecard[] = Array.from(deptMap.entries()).map(
    ([department, items]) => {
      const resolved = items.filter((c) => c.status === "Resolved");
      const resHours = items
        .map(computeResolutionHours)
        .filter((v): v is number => v !== null);
      const csats = items
        .map((c) => c.survey?.overall ?? c.rating)
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const npsValues = items
        .map((c) => c.survey?.nps)
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const reopenCount = items.reduce((sum, c) => sum + (c.reopen_count || 0), 0);
      const denom = Math.max(1, resolved.length + reopenCount);
      const slaCompliant = items.filter((c) => !c.is_overdue).length;

      return {
        department,
        totalTickets: items.length,
        resolvedCount: resolved.length,
        openCount: items.length - resolved.length,
        avgResolutionHours:
          resHours.length > 0
            ? Math.round((resHours.reduce((s, n) => s + n, 0) / resHours.length) * 10) / 10
            : null,
        avgCsat:
          csats.length > 0
            ? Math.round((csats.reduce((s, n) => s + n, 0) / csats.length) * 100) / 100
            : null,
        npsScore: computeNpsScore(npsValues).npsScore,
        reopenCount,
        reopenRatePct:
          resolved.length + reopenCount > 0 ? Math.round((reopenCount / denom) * 100) : 0,
        slaCompliancePct: items.length > 0 ? Math.round((slaCompliant / items.length) * 100) : 100,
        monthlyTrend: buildMonthlyTrend(items),
      };
    }
  );
  departmentScorecards.sort((a, b) => b.slaCompliancePct - a.slaCompliancePct);

  // Build Opt-In Student "Campus Hero" Board
  const userByEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));
  const heroBuckets = new Map<
    string,
    {
      studentName: string;
      department: string;
      fixedReports: number;
      communityUpvotes: number;
      recentFixes: Array<{ complaint_id: string; category: string; location: string }>;
    }
  >();

  for (const c of activeTickets) {
    if (c.status !== "Resolved" || c.is_anonymous || c.is_truly_anonymous || c.is_confidential) {
      continue;
    }
    const emailKey = String(c.student_email || "").toLowerCase();
    const matchedUser = emailKey ? userByEmail.get(emailKey) : undefined;
    // Respect explicit opt-out privacy preference
    if (matchedUser && matchedUser.privacyPreferences?.campusHeroOptIn === false) {
      continue;
    }
    const bucketKey = emailKey || c.student_name.toLowerCase();
    if (!bucketKey) continue;

    const existing = heroBuckets.get(bucketKey) || {
      studentName: matchedUser?.name || c.student_name,
      department: matchedUser?.department || "Campus Student",
      fixedReports: 0,
      communityUpvotes: 0,
      recentFixes: [],
    };
    existing.fixedReports += 1;
    existing.communityUpvotes += Math.max(1, Number(c.upvote_count) || 1);
    existing.recentFixes.push({
      complaint_id: c.complaint_id,
      category: c.category,
      location: c.location,
    });
    heroBuckets.set(bucketKey, existing);
  }

  const campusHeroes: CampusHeroEntry[] = Array.from(heroBuckets.values())
    .map((h) => ({
      ...h,
      tier:
        h.fixedReports >= 3 || h.communityUpvotes >= 10
          ? ("Campus Trailblazer" as const)
          : h.fixedReports >= 2 || h.communityUpvotes >= 4
            ? ("Community Builder" as const)
            : ("Fix Catalyst" as const),
      recentFixes: h.recentFixes.slice(0, 3),
    }))
    .sort((a, b) => b.fixedReports * 5 + b.communityUpvotes - (a.fixedReports * 5 + a.communityUpvotes));

  // Overall metrics
  const allCsats = activeTickets
    .map((c) => c.survey?.overall ?? c.rating)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const allNps = activeTickets
    .map((c) => c.survey?.nps)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const totalResolved = activeTickets.filter((c) => c.status === "Resolved").length;
  const totalReopened = activeTickets.reduce((s, c) => s + (c.reopen_count || 0), 0);
  const totalCompliant = activeTickets.filter((c) => !c.is_overdue).length;

  return {
    officerScorecards,
    departmentScorecards,
    optInLeaderboard,
    campusHeroes,
    overallMetrics: {
      totalComplaints: activeTickets.length,
      resolvedCount: totalResolved,
      avgCsat:
        allCsats.length > 0
          ? Math.round((allCsats.reduce((s, n) => s + n, 0) / allCsats.length) * 100) / 100
          : null,
      npsScore: computeNpsScore(allNps).npsScore,
      overallReopenRatePct:
        totalResolved + totalReopened > 0
          ? Math.round((totalReopened / (totalResolved + totalReopened)) * 100)
          : 0,
      overallSlaCompliancePct:
        activeTickets.length > 0 ? Math.round((totalCompliant / activeTickets.length) * 100) : 100,
    },
  };
}

export interface YouSaidWeDidItem {
  complaint_id: string;
  category: string;
  department: string;
  campus_zone: string;
  location: string;
  youSaid: string;
  weDid: string;
  resolvedDate: string;
  resolutionHours: number | null;
  upvotes: number;
  csat: number | null;
}

/**
 * Auto-generates the public "You said, we did" showcase from resolved, non-confidential
 * campus complaints with all reporter PII strictly excluded.
 */
export function buildYouSaidWeDidFeed(
  complaints: IComplaint[],
  options: { category?: string; limit?: number } = {}
): {
  items: YouSaidWeDidItem[];
  stats: {
    totalFixed: number;
    avgCsat: number | null;
    npsScore: number | null;
    avgResolutionHours: number | null;
    categoriesImproved: string[];
  };
} {
  const eligible = complaints.filter(
    (c) =>
      !c.is_archived &&
      !c.is_confidential &&
      c.status === "Resolved" &&
      Boolean(c.feedback || c.history?.some((h) => h.status === "Resolved" && h.note))
  );

  const filtered =
    options.category && options.category !== "All"
      ? eligible.filter((c) => c.category === options.category)
      : eligible;

  const sorted = [...filtered].sort((a, b) =>
    String(b.resolution_date || "").localeCompare(String(a.resolution_date || ""))
  );

  const items: YouSaidWeDidItem[] = sorted.slice(0, options.limit || 24).map((c) => {
    const resolvedHistoryNote =
      [...(c.history || [])].reverse().find((h) => h.status === "Resolved" && h.note)?.note || "";
    return {
      complaint_id: c.complaint_id,
      category: c.category,
      department: c.department,
      campus_zone: c.campus_zone,
      location: c.location,
      youSaid: c.description.slice(0, 220),
      weDid: (c.feedback || resolvedHistoryNote || "Corrective action completed and verified.").slice(
        0,
        240
      ),
      resolvedDate: c.resolution_date || c.date_submitted,
      resolutionHours: computeResolutionHours(c),
      upvotes: Math.max(1, Number(c.upvote_count) || 1),
      csat: c.survey?.overall ?? c.rating ?? null,
    };
  });

  const csats = eligible
    .map((c) => c.survey?.overall ?? c.rating)
    .filter((v): v is number => typeof v === "number");
  const npsVals = eligible
    .map((c) => c.survey?.nps)
    .filter((v): v is number => typeof v === "number");
  const hours = eligible
    .map(computeResolutionHours)
    .filter((v): v is number => v !== null);
  const categoriesImproved = Array.from(new Set(eligible.map((c) => c.category))).sort();

  return {
    items,
    stats: {
      totalFixed: eligible.length,
      avgCsat:
        csats.length > 0
          ? Math.round((csats.reduce((s, n) => s + n, 0) / csats.length) * 100) / 100
          : null,
      npsScore: computeNpsScore(npsVals).npsScore,
      avgResolutionHours:
        hours.length > 0
          ? Math.round((hours.reduce((s, n) => s + n, 0) / hours.length) * 10) / 10
          : null,
      categoriesImproved,
    },
  };
}

/**
 * Resolves the next escalation tier (+1) when a student reopens a resolved ticket:
 * Tier 0 (Coordinator) -> Tier 1 (HOD) -> Tier 2 (Administrator) -> Tier 3 (Super Administrator).
 */
export function resolveNextEscalationTier(
  currentTier: number,
  department: string,
  users: IUser[]
): { nextTier: number; roleLabel: string; officerName: string; officerEmail: string } {
  const nextTier = Math.min(3, Math.max(1, currentTier + 1));
  const roleByTier: Record<number, string> = {
    1: "HOD",
    2: "Administrator",
    3: "Super Administrator",
  };
  const targetRole = roleByTier[nextTier] || "Administrator";

  const deptMatch = users.find(
    (u) =>
      u.role === targetRole &&
      u.isAvailable !== false &&
      !u.onLeave &&
      u.department.toLowerCase() === String(department || "").toLowerCase()
  );
  const roleMatch =
    deptMatch ||
    users.find((u) => u.role === targetRole && u.isAvailable !== false && !u.onLeave) ||
    users.find((u) => u.role === "Administrator");

  return {
    nextTier,
    roleLabel: targetRole,
    officerName: roleMatch?.name || `${targetRole} Escalation Desk`,
    officerEmail: roleMatch?.email || "admin@campus.edu",
  };
}
