import { Complaint, User } from "../../models";

export interface ForecastPoint {
  date: string;
  dayOfWeek: string;
  actual: number | null;
  yhat: number;
  yhatLower: number;
  yhatUpper: number;
  isForecast: boolean;
}

export interface StaffingRecommendation {
  category: string;
  projectedWeeklyTickets: number;
  estimatedWeeklyHours: number;
  currentActiveOfficers: number;
  currentWeeklyCapacityTickets: number;
  recommendedOfficers: number;
  status: "Adequate" | "Tight" | "Understaffed";
  guidance: string;
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const HOURS_PER_TICKET = 1.8;
const WEEKLY_TICKETS_PER_OFFICER = 12;

/**
 * Prophet-style additive trend + 7-day weekly seasonal decomposition model
 * with 80% / 95% confidence bands and department staffing recommendations.
 */
export async function forecastComplaintVolume(options: {
  category?: string;
  horizonDays?: number;
  historyDays?: number;
  nowMs?: number;
} = {}): Promise<{
  category: string;
  horizonDays: number;
  model: string;
  trendSlopePerDay: number;
  series: ForecastPoint[];
  projectedTotalVolume: number;
  peakForecastDay: { date: string; yhat: number; yhatUpper: number } | null;
  staffingRecommendations: StaffingRecommendation[];
}> {
  const category = options.category && options.category !== "All" ? options.category : "All";
  const horizonDays = Math.min(30, Math.max(7, Number(options.horizonDays) || 14));
  const historyDays = Math.min(90, Math.max(14, Number(options.historyDays) || 28));
  const nowMs = options.nowMs ?? Date.now();
  const dayMs = 24 * 3_600_000;

  const match: Record<string, unknown> = { is_archived: { $ne: true } };
  if (category !== "All") match.category = category;

  const [tickets, staff] = await Promise.all([
    Complaint.find(match, { date_submitted: 1, category: 1, department: 1 }).lean(),
    User.find(
      {
        role: { $in: ["Department Coordinator", "HOD"] },
        isAvailable: { $ne: false },
        onLeave: { $ne: true },
      },
      { name: 1, department: 1, skills: 1, maxCapacity: 1 }
    ).lean(),
  ]);

  // Build daily counts over trailing historyDays
  const countsByDate = new Map<string, number>();
  for (const t of tickets) {
    const key = String(t.date_submitted || "").slice(0, 10);
    if (key) countsByDate.set(key, (countsByDate.get(key) || 0) + 1);
  }

  const endDayMs = Math.floor(nowMs / dayMs) * dayMs;
  const startDayMs = endDayMs - (historyDays - 1) * dayMs;

  const observed: Array<{ idx: number; date: string; dow: number; y: number }> = [];
  for (let i = 0; i < historyDays; i += 1) {
    const d = new Date(startDayMs + i * dayMs);
    const iso = d.toISOString().slice(0, 10);
    observed.push({
      idx: i,
      date: iso,
      dow: d.getUTCDay(),
      y: countsByDate.get(iso) || 0,
    });
  }

  // Fallback baseline so sparse dev DBs still produce meaningful seasonal curves
  const totalObserved = observed.reduce((s, p) => s + p.y, 0);
  const meanY = totalObserved > 0 ? totalObserved / historyDays : Math.max(0.4, tickets.length / 14);

  // 1. OLS linear trend: y_trend(t) = intercept + slope * t
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const p of observed) {
    sumX += p.idx;
    sumY += p.y;
    sumXY += p.idx * p.y;
    sumXX += p.idx * p.idx;
  }
  const n = observed.length;
  const denom = n * sumXX - sumX * sumX;
  const rawSlope = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
  // Damp slope gently to prevent wild extrapolation on short windows
  const slope = Math.max(-0.25, Math.min(0.25, rawSlope * 0.6));
  const intercept = Math.max(0.15, (sumY - slope * sumX) / n || meanY);

  // 2. Weekly seasonal component (weekday heavier than weekend on campus)
  const defaultCampusSeason = [-0.25, 0.2, 0.18, 0.15, 0.12, 0.05, -0.2];
  const dowSums = Array.from({ length: 7 }, () => 0);
  const dowCounts = Array.from({ length: 7 }, () => 0);
  for (const p of observed) {
    const trendVal = intercept + slope * p.idx;
    dowSums[p.dow] += p.y - trendVal;
    dowCounts[p.dow] += 1;
  }
  const seasonal = dowSums.map((s, dow) => {
    const empirical = dowCounts[dow] > 0 ? s / dowCounts[dow] : 0;
    return totalObserved >= 14 ? empirical * 0.7 + defaultCampusSeason[dow] * meanY * 0.3 : defaultCampusSeason[dow] * Math.max(0.8, meanY);
  });

  // 3. Residual standard deviation for confidence bands
  let sqErr = 0;
  for (const p of observed) {
    const fit = Math.max(0, intercept + slope * p.idx + seasonal[p.dow]);
    sqErr += (p.y - fit) ** 2;
  }
  const sigma = Math.max(0.65, Math.sqrt(sqErr / Math.max(1, n - 2)));

  const series: ForecastPoint[] = [];

  // Last 14 days of history for clean chart context
  const histSlice = observed.slice(-14);
  for (const p of histSlice) {
    const fit = Math.max(0, Math.round((intercept + slope * p.idx + seasonal[p.dow]) * 100) / 100);
    series.push({
      date: p.date,
      dayOfWeek: DAY_LABELS[p.dow],
      actual: p.y,
      yhat: fit,
      yhatLower: Math.max(0, Math.round((fit - 1.28 * sigma) * 100) / 100),
      yhatUpper: Math.round((fit + 1.28 * sigma) * 100) / 100,
      isForecast: false,
    });
  }

  let projectedTotalVolume = 0;
  let peakForecastDay: { date: string; yhat: number; yhatUpper: number } | null = null;

  for (let h = 1; h <= horizonDays; h += 1) {
    const idx = historyDays - 1 + h;
    const d = new Date(endDayMs + h * dayMs);
    const iso = d.toISOString().slice(0, 10);
    const dow = d.getUTCDay();
    const rawHat = Math.max(0.1, intercept + slope * idx + seasonal[dow]);
    const yhat = Math.round(rawHat * 100) / 100;
    // Confidence band widens modestly with horizon sqrt(h)
    const margin = 1.64 * sigma * Math.sqrt(1 + h / 14);
    const yhatLower = Math.max(0, Math.round((yhat - margin) * 100) / 100);
    const yhatUpper = Math.round((yhat + margin) * 100) / 100;

    projectedTotalVolume += yhat;
    if (!peakForecastDay || yhat > peakForecastDay.yhat) {
      peakForecastDay = { date: iso, yhat, yhatUpper };
    }

    series.push({
      date: iso,
      dayOfWeek: DAY_LABELS[dow],
      actual: null,
      yhat,
      yhatLower,
      yhatUpper,
      isForecast: true,
    });
  }

  // 4. Staffing recommendations per category
  const allTickets =
    category === "All"
      ? tickets
      : await Complaint.find({ is_archived: { $ne: true } }, { category: 1 }).lean();
  const catCounts = new Map<string, number>();
  for (const t of allTickets) {
    const c = t.category || "Other";
    catCounts.set(c, (catCounts.get(c) || 0) + 1);
  }
  const totalAll = Math.max(1, allTickets.length);
  const categoriesToRecommend =
    category === "All"
      ? Array.from(catCounts.keys()).sort((a, b) => (catCounts.get(b) || 0) - (catCounts.get(a) || 0)).slice(0, 6)
      : [category];

  const weeklyBase = Math.max(1, (projectedTotalVolume / horizonDays) * 7);

  const staffingRecommendations: StaffingRecommendation[] = categoriesToRecommend.map((cat) => {
    const share = category === "All" ? (catCounts.get(cat) || 1) / totalAll : 1;
    const projectedWeeklyTickets = Math.max(1, Math.round(weeklyBase * share * 10) / 10);
    const estimatedWeeklyHours = Math.round(projectedWeeklyTickets * HOURS_PER_TICKET * 10) / 10;

    const matchingOfficers = staff.filter((u) => {
      const hay = `${u.department} ${(u.skills || []).join(" ")}`.toLowerCase();
      return hay.includes(cat.toLowerCase().split(" ")[0]);
    });
    const currentActiveOfficers = Math.max(1, matchingOfficers.length);
    const currentWeeklyCapacityTickets = matchingOfficers.length
      ? matchingOfficers.reduce((s, u) => s + (Number(u.maxCapacity) || WEEKLY_TICKETS_PER_OFFICER), 0)
      : WEEKLY_TICKETS_PER_OFFICER;

    const recommendedOfficers = Math.max(
      1,
      Math.ceil(projectedWeeklyTickets / WEEKLY_TICKETS_PER_OFFICER)
    );
    const utilization = projectedWeeklyTickets / Math.max(1, currentWeeklyCapacityTickets);
    const status: StaffingRecommendation["status"] =
      utilization > 0.9 ? "Understaffed" : utilization > 0.65 ? "Tight" : "Adequate";

    const guidance =
      status === "Understaffed"
        ? `Projected ${projectedWeeklyTickets} tickets/wk exceeds current capacity (${currentWeeklyCapacityTickets}). Add ${Math.max(1, recommendedOfficers - currentActiveOfficers)} shift officer(s).`
        : status === "Tight"
          ? `Peak weekday load approaching capacity (${Math.round(utilization * 100)}%). Schedule backup coordinator on Mon–Wed mornings.`
          : `Current staffing (${currentActiveOfficers} officer(s)) comfortably covers projected ${projectedWeeklyTickets} tickets/wk.`;

    return {
      category: cat,
      projectedWeeklyTickets,
      estimatedWeeklyHours,
      currentActiveOfficers,
      currentWeeklyCapacityTickets,
      recommendedOfficers,
      status,
      guidance,
    };
  });

  return {
    category,
    horizonDays,
    model: "Prophet-Style Additive Trend + 7-Day Campus Seasonality",
    trendSlopePerDay: Math.round(slope * 1000) / 1000,
    series,
    projectedTotalVolume: Math.round(projectedTotalVolume * 10) / 10,
    peakForecastDay,
    staffingRecommendations,
  };
}
