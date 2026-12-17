import type { RagCitation } from "./vectorStore";

export * from "./embeddings";
export * from "./policyDocs";
export * from "./sessionMemory";
export * from "./vectorStore";

export function formatCitationsForPrompt(citations: RagCitation[]): string {
  if (!citations.length) return "";
  return citations
    .map(
      (c) =>
        `[${c.sourceId}] (${c.sourceType.toUpperCase()} · ${c.category}) ${c.title}: ${c.snippet}`
    )
    .join("\n");
}

export function enrichFallbackReplyWithCitations(
  baseReply: string,
  citations: RagCitation[]
): string {
  if (!citations.length) return baseReply;
  const top = citations[0];
  const citeList = citations.map((c) => `[${c.sourceId}]`).join(", ");
  if (baseReply.includes(top.sourceId)) return baseReply;
  return `${baseReply}\n\nRelevant campus references (${citeList}): ${top.title} — ${top.snippet.slice(0, 180)}`;
}

export function buildLocalOfficerSuggestedReply(params: {
  complaintId?: string;
  studentName?: string;
  category: string;
  status?: string;
  priority?: string;
  description: string;
  officerName?: string;
  officerNote?: string;
  tone?: "empathetic" | "formal" | "concise";
  citations: RagCitation[];
}): string {
  const greetingName =
    params.studentName && !/^anonymous/i.test(params.studentName)
      ? params.studentName.split(" ")[0]
      : "Student";
  const ticketRef = params.complaintId ? ` (${params.complaintId})` : "";
  const slaHint =
    params.priority === "High"
      ? "24 working hours (High Priority SLA)"
      : params.priority === "Low"
        ? "120 working hours (Low Priority SLA)"
        : "72 working hours (Standard SLA)";
  const statusLine =
    params.status === "Resolved"
      ? "We have completed the corrective work on your complaint and welcome your satisfaction survey feedback."
      : params.status === "Escalated"
        ? "Your complaint has been escalated for prioritized senior review and rapid resolution."
        : `Our ${params.category} team has reviewed your report and scheduled action within our ${slaHint} commitment.`;
  const noteLine = params.officerNote?.trim()
    ? ` Action update: ${params.officerNote.trim()}`
    : "";
  const citeLine =
    params.citations.length > 0
      ? ` Per campus guidance (${params.citations.map((c) => `[${c.sourceId}]`).join(", ")}), ${params.citations[0].title} applies to this request.`
      : "";
  const opener =
    params.tone === "formal"
      ? `Dear ${greetingName}, thank you for formally reporting this ${params.category} matter${ticketRef}.`
      : params.tone === "concise"
        ? `Hi ${greetingName}, thanks for flagging this ${params.category} issue${ticketRef}.`
        : `Dear ${greetingName}, thank you for bringing this ${params.category} concern${ticketRef} to our attention—we understand how disruptive this can be.`;
  const signOff = params.officerName ? `\n\nWarm regards,\n${params.officerName}` : "\n\nWarm regards,\nCampus Grievance Redressal Desk";

  return `${opener} ${statusLine}${noteLine}${citeLine} Please reply here if the situation changes or you need immediate assistance.${signOff}`;
}
