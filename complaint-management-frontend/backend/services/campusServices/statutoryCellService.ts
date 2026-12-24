import { StatutoryCase, type IStatutoryCase, type StatutoryCellType } from "../../models";
import { decryptField, encryptField } from "../security/fieldEncryptionService";

/**
 * Mandatory statutory timelines aligned with UGC Anti-Ragging Regulations,
 * POSH Act 2013 (ICC), and UGC SC/ST Prevention of Caste-Based Discrimination norms.
 */
export function computeStatutoryDeadlines(cellType: StatutoryCellType, filedAt = new Date()) {
  const addHours = (h: number) => new Date(filedAt.getTime() + h * 3_600_000).toISOString();
  if (cellType === "Anti-Ragging") {
    return {
      preliminaryInquiryDueAt: addHours(24), // 24h UGC FIR/preliminary mandate
      inquiryReportDueAt: addHours(24 * 7), // 7-day committee inquiry
      finalActionDueAt: addHours(24 * 15), // 15-day final disciplinary order
    };
  }
  if (cellType === "ICC") {
    return {
      preliminaryInquiryDueAt: addHours(24 * 7), // 7-day notice to respondent
      inquiryReportDueAt: addHours(24 * 60), // 60-day inquiry completion
      finalActionDueAt: addHours(24 * 90), // 90-day POSH Act statutory limit
    };
  }
  // SC-ST Cell
  return {
    preliminaryInquiryDueAt: addHours(24 * 3), // 72h preliminary review
    inquiryReportDueAt: addHours(24 * 15), // 15-day inquiry report
    finalActionDueAt: addHours(24 * 30), // 30-day resolution & compliance
  };
}

export function isStatutoryCommitteeViewer(role?: string): boolean {
  return role === "Statutory Committee" || role === "Super Administrator";
}

export function canViewerAccessStatutoryCase(
  caseDoc: Pick<IStatutoryCase, "complainantUserId" | "complainantEmail">,
  viewer?: { sub?: string; email?: string; role?: string } | null
): boolean {
  if (!viewer) return false;
  if (isStatutoryCommitteeViewer(viewer.role)) return true;
  if (viewer.sub && caseDoc.complainantUserId === viewer.sub) return true;
  if (
    viewer.email &&
    caseDoc.complainantEmail &&
    caseDoc.complainantEmail.toLowerCase() === viewer.email.toLowerCase()
  ) {
    return true;
  }
  return false;
}

export function decryptStatutoryCaseForAuthorizedViewer(caseDoc: IStatutoryCase) {
  return {
    ...caseDoc,
    summary: decryptField(caseDoc.encryptedSummary),
    evidenceVault: (caseDoc.evidenceVault || []).map((ev) => ({
      ...ev,
      note: ev.encryptedNote ? decryptField(ev.encryptedNote) : "",
    })),
  };
}

export function encryptStatutorySummary(plainSummary: string): string {
  return encryptField(plainSummary);
}

export function encryptEvidenceNote(plainNote: string): string {
  return plainNote ? encryptField(plainNote) : "";
}

export async function buildStatutoryComplianceReport(cellTypeFilter?: StatutoryCellType | "All") {
  const query =
    cellTypeFilter && cellTypeFilter !== "All" ? { cellType: cellTypeFilter } : {};
  const cases = await StatutoryCase.find(query).lean();
  const nowMs = Date.now();

  const cellBreakdown = (["Anti-Ragging", "ICC", "SC-ST"] as const).map((cell) => {
    const subset = cases.filter((c) => c.cellType === cell);
    const closed = subset.filter((c) => c.status === "Closed" || c.status === "Action Taken").length;
    const overdue = subset.filter((c) => {
      if (c.status === "Closed") return false;
      const dueMs = Date.parse(c.mandatoryDeadlines.finalActionDueAt);
      return Number.isFinite(dueMs) && dueMs < nowMs;
    }).length;
    const withinTimelinePct = subset.length
      ? Math.round(((subset.length - overdue) / subset.length) * 100)
      : 100;

    return {
      cellType: cell,
      totalCases: subset.length,
      openCases: subset.length - closed,
      closedOrActioned: closed,
      overdueMandates: overdue,
      timelineCompliancePct: withinTimelinePct,
      evidenceItemsVaulted: subset.reduce((s, c) => s + (c.evidenceVault?.length || 0), 0),
    };
  });

  const totalCases = cases.length;
  const totalOverdue = cellBreakdown.reduce((s, b) => s + b.overdueMandates, 0);

  return {
    generatedAt: new Date().toISOString(),
    statutoryFrameworks: [
      "UGC Anti-Ragging Regulations (2009)",
      "Sexual Harassment of Women at Workplace (POSH) Act 2013 — ICC",
      "UGC (Promotion of Equity in Higher Educational Institutions) SC/ST Cell",
    ],
    piiRedacted: true,
    totals: {
      totalCases,
      openCases: cellBreakdown.reduce((s, b) => s + b.openCases, 0),
      closedOrActioned: cellBreakdown.reduce((s, b) => s + b.closedOrActioned, 0),
      overdueMandates: totalOverdue,
      overallTimelineCompliancePct: totalCases
        ? Math.round(((totalCases - totalOverdue) / totalCases) * 100)
        : 100,
    },
    byCell: cellBreakdown,
  };
}
