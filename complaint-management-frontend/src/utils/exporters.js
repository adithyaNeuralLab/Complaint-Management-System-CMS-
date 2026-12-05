import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import writeXlsxFile from "write-excel-file/browser";

export function escapeCsvCell(value) {
  let str = String(value ?? "");
  // Prevent CSV formula injection in Excel/Calc when cells start with =, +, -, @, tab, or CR
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return /[",\r\n]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
}

export function exportComplaintsToCsv(complaints) {
  const headers = [
    "Complaint ID",
    "Tracking Token",
    "Reporter",
    "Category",
    "Department",
    "Zone",
    "Location",
    "Description",
    "Priority",
    "Score",
    "Status",
    "Assigned To",
    "Submitted",
    "SLA Due",
    "Resolved",
    "Rating",
  ];
  const rows = complaints.map((c) => [
    c.complaint_id,
    c.tracking_token || "",
    c.is_anonymous ? "Anonymous" : c.student_name,
    c.category,
    c.department || "",
    c.campus_zone || "",
    c.location || "",
    c.description,
    c.priority,
    c.priority_score || "",
    c.status,
    c.assigned_to || "",
    c.date_submitted || "",
    c.sla_due_at ? c.sla_due_at.slice(0, 10) : "",
    c.resolution_date || "",
    c.rating ?? "",
  ]);
  const csvContent = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `cms-complaints-${new Date().toISOString().split("T")[0]}.csv`;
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
  link.download = `cms-complaints-${new Date().toISOString().split("T")[0]}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function exportComplaintsToExcel(complaints, title = "Campus Complaints Report") {
  const headers = [
    "Ticket ID",
    "Tracking Token",
    "Reporter",
    "Category",
    "Department",
    "Zone",
    "Location",
    "Priority",
    "Priority Score",
    "Status",
    "Assigned To",
    "Date Submitted",
    "Resolution Date",
    "SLA Overdue",
    "Rating",
    "Description",
  ];

  const headerRow = headers.map((h) => ({ value: h, fontWeight: "bold" }));
  const dataRows = complaints.map((c) => [
    { type: String, value: String(c.complaint_id || "") },
    { type: String, value: String(c.tracking_token || "") },
    { type: String, value: c.is_anonymous ? "Anonymous Reporter" : String(c.student_name || "") },
    { type: String, value: String(c.category || "") },
    { type: String, value: String(c.department || "") },
    { type: String, value: String(c.campus_zone || "") },
    { type: String, value: String(c.location || "") },
    { type: String, value: String(c.priority || "") },
    { type: Number, value: Number(c.priority_score || 0) },
    { type: String, value: String(c.status || "") },
    { type: String, value: String(c.assigned_to || "") },
    { type: String, value: String(c.date_submitted || "") },
    { type: String, value: String(c.resolution_date || "") },
    { type: String, value: c.is_overdue ? "Yes" : "No" },
    { type: String, value: c.rating != null ? String(c.rating) : "" },
    { type: String, value: String(c.description || "") },
  ]);

  await writeXlsxFile([headerRow, ...dataRows], {
    fileName: `${title.toLowerCase().replace(/\s+/g, "-")}-${new Date().toISOString().split("T")[0]}.xlsx`,
  });
}

export function exportComplaintsToPdf(complaints, { title = "Campus Grievance & CMS Report", dateFrom = "", dateTo = "", department = "All" } = {}) {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  doc.setFontSize(16);
  doc.text(title, 40, 40);
  doc.setFontSize(10);
  doc.text(
    `Generated: ${new Date().toLocaleString()} | Department: ${department} | Date Range: ${dateFrom || "Start"} to ${dateTo || "Present"} | Total: ${complaints.length}`,
    40,
    58
  );

  autoTable(doc, {
    startY: 74,
    head: [["ID", "Reporter", "Category", "Department", "Priority", "Status", "Assignee", "Submitted", "Resolved"]],
    body: complaints.map((c) => [
      c.complaint_id,
      c.is_anonymous ? "Anonymous" : c.student_name,
      c.category,
      c.department || "—",
      `${c.priority} (${c.priority_score || 27})`,
      c.status,
      c.assigned_to || "—",
      c.date_submitted || "—",
      c.resolution_date || "—",
    ]),
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [29, 78, 216] },
  });

  doc.save(`cms-report-${new Date().toISOString().split("T")[0]}.pdf`);
}

export function exportCompliancePdf(report) {
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const s = report?.summary || {};
  doc.setFontSize(16);
  doc.text(`${report?.framework || "NAAC"} Institutional Grievance Compliance Report`, 40, 48);
  doc.setFontSize(10);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 66);
  doc.text(`Criterion Mapping: ${report?.criterionMapping || "Criterion 5.1.4"}`, 40, 82);

  autoTable(doc, {
    startY: 102,
    head: [["Governance KPI Metric", "Value"]],
    body: [
      ["Total Grievances Recorded", String(s.totalGrievancesRecorded ?? 0)],
      ["Resolved Grievances", String(s.resolvedCount ?? 0)],
      ["Resolution Rate (%)", `${s.resolutionRatePercent ?? 100}%`],
      ["SLA Working-Day Compliance (%)", `${s.slaCompliancePercent ?? 100}%`],
      ["Average Resolution Time (Hours)", `${s.avgResolutionHours ?? 24}h`],
      ["Average Student Satisfaction (/5)", String(s.avgStudentSatisfactionOutOf5 ?? "4.5")],
      ["Confidential Cases Handled", String(s.confidentialCasesHandled ?? 0)],
      ["Emergency SOS Incidents", String(s.emergencySosIncidents ?? 0)],
      ["HOD/Counsellor Meetings Conducted", String(s.counselingAndHodMeetingsHeld ?? 0)],
      ["Tracked Infrastructure Assets", String(s.trackedInfrastructureAssets ?? 0)],
      ["Maintenance Budget Utilization (%)", `${s.budgetUtilizationPercent ?? 0}%`],
    ],
    headStyles: { fillColor: [15, 118, 110] },
  });

  doc.save(`compliance-${String(report?.framework || "naac").toLowerCase()}-${new Date().toISOString().split("T")[0]}.pdf`);
}
