import type { IComplaint, ITriageCondition, ITriageRule, ITriageRuleActions } from "../../models";

export interface RuleSimulationTicketMatch {
  complaint_id: string;
  category: string;
  campus_zone: string;
  currentPriority: string;
  currentAssignee: string;
  currentStatus: string;
  descriptionPreview: string;
}

export interface RuleSimulationResult {
  ruleName: string;
  totalEvaluated: number;
  matchedCount: number;
  matchRatePercent: number;
  matchedTickets: RuleSimulationTicketMatch[];
  actionPreview: ITriageRuleActions;
}

function resolveFieldValue(
  complaint: Partial<IComplaint>,
  field: ITriageCondition["field"],
  nowMs: number
): string | number | boolean {
  switch (field) {
    case "category":
      return String(complaint.category || "");
    case "campus_zone":
      return String(complaint.campus_zone || "");
    case "priority":
      return String(complaint.priority || "");
    case "status":
      return String(complaint.status || "");
    case "description":
      return String(complaint.description || "");
    case "location":
      return String(complaint.location || "");
    case "sentiment_label":
      return String(complaint.sentiment?.label || "Neutral");
    case "upvote_count":
      return Number(complaint.upvote_count || 1);
    case "is_emergency":
      return Boolean(complaint.is_emergency);
    case "is_confidential":
      return Boolean(complaint.is_confidential);
    case "age_hours": {
      if (!complaint.date_submitted) return 0;
      const subMs = Date.parse(complaint.date_submitted);
      if (Number.isNaN(subMs)) return 0;
      return Math.max(0, Number(((nowMs - subMs) / 3_600_000).toFixed(1)));
    }
    default:
      return "";
  }
}

export function evaluateCondition(
  condition: ITriageCondition,
  complaint: Partial<IComplaint>,
  nowMs = Date.now()
): boolean {
  const actual = resolveFieldValue(complaint, condition.field, nowMs);
  const expected = condition.value;

  switch (condition.operator) {
    case "equals":
      if (typeof actual === "boolean") {
        return actual === (expected === true || expected === "true");
      }
      if (typeof actual === "number" && !Number.isNaN(Number(expected))) {
        return actual === Number(expected);
      }
      return String(actual).toLowerCase() === String(expected).toLowerCase();

    case "not_equals":
      if (typeof actual === "boolean") {
        return actual !== (expected === true || expected === "true");
      }
      return String(actual).toLowerCase() !== String(expected).toLowerCase();

    case "contains":
      return String(actual).toLowerCase().includes(String(expected).toLowerCase());

    case "gte":
      return Number(actual) >= Number(expected);

    case "lte":
      return Number(actual) <= Number(expected);

    case "in": {
      const list = Array.isArray(expected)
        ? expected.map((v) => String(v).toLowerCase())
        : String(expected)
            .split(",")
            .map((v) => v.trim().toLowerCase())
            .filter(Boolean);
      return list.includes(String(actual).toLowerCase());
    }
    default:
      return false;
  }
}

export function evaluateTriageRule(
  rule: Pick<ITriageRule, "matchMode" | "conditions">,
  complaint: Partial<IComplaint>,
  nowMs = Date.now()
): boolean {
  const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
  if (conditions.length === 0) return false;
  if (rule.matchMode === "ANY") {
    return conditions.some((c) => evaluateCondition(c, complaint, nowMs));
  }
  return conditions.every((c) => evaluateCondition(c, complaint, nowMs));
}

export function applyMatchingRules(
  rules: ITriageRule[],
  complaint: Partial<IComplaint>,
  nowMs = Date.now()
): {
  matchedRuleIds: string[];
  mergedActions: ITriageRuleActions;
} {
  const active = rules
    .filter((r) => r.enabled)
    .toSorted((a, b) => (a.priorityOrder || 10) - (b.priorityOrder || 10));

  const matchedRuleIds: string[] = [];
  const mergedActions: ITriageRuleActions = {};

  for (const rule of active) {
    if (!evaluateTriageRule(rule, complaint, nowMs)) continue;
    matchedRuleIds.push(rule.rule_id);
    if (rule.actions.assignTo && !mergedActions.assignTo) {
      mergedActions.assignTo = rule.actions.assignTo;
    }
    if (rule.actions.setPriority && !mergedActions.setPriority) {
      mergedActions.setPriority = rule.actions.setPriority;
    }
    if (rule.actions.setDepartment && !mergedActions.setDepartment) {
      mergedActions.setDepartment = rule.actions.setDepartment;
    }
    if (rule.actions.escalate) {
      mergedActions.escalate = true;
    }
    if (rule.actions.notifyRole && !mergedActions.notifyRole) {
      mergedActions.notifyRole = rule.actions.notifyRole;
    }
    if (rule.actions.addTag) {
      mergedActions.addTag = mergedActions.addTag
        ? `${mergedActions.addTag},${rule.actions.addTag}`
        : rule.actions.addTag;
    }
  }

  return { matchedRuleIds, mergedActions };
}

export function simulateRuleAgainstHistory(
  rule: Pick<ITriageRule, "name" | "matchMode" | "conditions" | "actions">,
  historicalComplaints: Array<Partial<IComplaint>>,
  nowMs = Date.now()
): RuleSimulationResult {
  const matched: RuleSimulationTicketMatch[] = [];

  for (const ticket of historicalComplaints) {
    if (evaluateTriageRule(rule, ticket, nowMs)) {
      matched.push({
        complaint_id: String(ticket.complaint_id || ""),
        category: String(ticket.category || ""),
        campus_zone: String(ticket.campus_zone || ""),
        currentPriority: String(ticket.priority || "Medium"),
        currentAssignee: String(ticket.assigned_to || ""),
        currentStatus: String(ticket.status || "Pending"),
        descriptionPreview: String(ticket.description || "").slice(0, 100),
      });
    }
  }

  const totalEvaluated = historicalComplaints.length;
  const matchRatePercent =
    totalEvaluated > 0 ? Number(((matched.length / totalEvaluated) * 100).toFixed(1)) : 0;

  return {
    ruleName: rule.name || "Draft Rule",
    totalEvaluated,
    matchedCount: matched.length,
    matchRatePercent,
    matchedTickets: matched.slice(0, 50),
    actionPreview: rule.actions || {},
  };
}
