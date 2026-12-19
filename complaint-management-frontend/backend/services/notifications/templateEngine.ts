import {
  NotificationTemplate,
  type INotificationTemplate,
  type INotificationTemplateLocale,
  type NotificationLocale,
} from "../../models";
import type { RenderedTemplateResult } from "./types";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resolvePath(variables: Record<string, unknown>, pathExpr: string): unknown {
  if (pathExpr in variables) return variables[pathExpr];
  const parts = pathExpr.split(".");
  let current: unknown = variables;
  for (const part of parts) {
    if (current && typeof current === "object" && part in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

export function interpolateString(
  template: string,
  variables: Record<string, unknown>,
  options: { htmlEscape?: boolean; missingOut?: Set<string> } = {}
): string {
  const { htmlEscape = false, missingOut } = options;
  return String(template || "").replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) => {
    const raw = resolvePath(variables, key);
    if (raw === undefined || raw === null) {
      missingOut?.add(key);
      return "";
    }
    const text = String(raw);
    // Allow explicitly trusted pre-built HTML blocks only for digestHtmlBlock
    if (htmlEscape && key !== "digestHtmlBlock") {
      return escapeHtml(text);
    }
    return text;
  });
}

function wrapEmailLayout(title: string, bodyContent: string, trackingPixelUrl?: string): string {
  const pixel = trackingPixelUrl
    ? `<img src="${escapeHtml(trackingPixelUrl)}" width="1" height="1" alt="" style="display:none;border:0;" />`
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
    <div style="background:#1d4ed8;color:#ffffff;padding:18px 24px;">
      <div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;opacity:0.9;">Campus CMS & Governance Platform</div>
      <h1 style="margin:6px 0 0;font-size:18px;font-weight:700;">${escapeHtml(title)}</h1>
    </div>
    <div style="padding:22px 24px;line-height:1.6;font-size:14px;">
      ${bodyContent}
    </div>
    <div style="padding:14px 24px;background:#f1f5f9;font-size:12px;color:#475569;">
      Manage your notification preferences, quiet hours, and digest frequency in the Campus CMS Notifications tab.
    </div>
  </div>
  ${pixel}
</body>
</html>`;
}

export const DEFAULT_NOTIFICATION_TEMPLATES: INotificationTemplate[] = [
  {
    templateKey: "complaint_created",
    name: "Complaint Registered",
    description: "Sent when a new grievance ticket is filed on Campus CMS.",
    eventType: "complaint_created",
    variables: ["recipientName", "ticketId", "category", "location", "priority", "department", "slaDue", "actionUrl"],
    enabled: true,
    updatedBy: "System",
    locales: {
      en: {
        subject: "[{{ticketId}}] Complaint Registered — {{category}} ({{priority}})",
        htmlBody:
          "<p>Hello <strong>{{recipientName}}</strong>,</p><p>Your complaint <strong>{{ticketId}}</strong> for <strong>{{category}}</strong> at {{location}} has been assigned to <strong>{{department}}</strong>.</p><p>Priority: <strong>{{priority}}</strong> · SLA Target: {{slaDue}}</p><p><a href=\"{{actionUrl}}\">Track Ticket Status</a></p>",
        textBody:
          "Hello {{recipientName}}, complaint {{ticketId}} ({{category}} at {{location}}) is logged with {{department}}. Priority: {{priority}}. SLA target: {{slaDue}}.",
        smsBody: "Campus CMS: Ticket {{ticketId}} ({{category}}) logged. Dept: {{department}}. SLA: {{slaDue}}.",
        pushTitle: "Complaint {{ticketId}} Logged",
        pushBody: "{{category}} at {{location}} assigned to {{department}} ({{priority}}).",
      },
      kn: {
        subject: "[{{ticketId}}] ದೂರು ದಾಖಲಾಗಿದೆ — {{category}} ({{priority}})",
        htmlBody:
          "<p>ನಮಸ್ಕಾರ <strong>{{recipientName}}</strong>,</p><p>ನಿಮ್ಮ ದೂರು <strong>{{ticketId}}</strong> ({{category}} · {{location}}) <strong>{{department}}</strong> ವಿಭಾಗಕ್ಕೆ ನಿಯೋಜಿಸಲಾಗಿದೆ.</p><p>ಆದ್ಯತೆ: <strong>{{priority}}</strong> · SLA ಗುರಿ: {{slaDue}}</p>",
        textBody:
          "ನಮಸ್ಕಾರ {{recipientName}}, ನಿಮ್ಮ ದೂರು {{ticketId}} ({{category}}) {{department}} ವಿಭಾಗಕ್ಕೆ ದಾಖಲಾಗಿದೆ. SLA: {{slaDue}}.",
        smsBody: "Campus CMS: ದೂರು {{ticketId}} ದಾಖಲಾಗಿದೆ. ವಿಭಾಗ: {{department}}.",
        pushTitle: "ದೂರು {{ticketId}} ದಾಖಲಾಗಿದೆ",
        pushBody: "{{category}} ({{location}}) - {{department}}.",
      },
      hi: {
        subject: "[{{ticketId}}] शिकायत दर्ज — {{category}} ({{priority}})",
        htmlBody:
          "<p>नमस्ते <strong>{{recipientName}}</strong>,</p><p>आपकी शिकायत <strong>{{ticketId}}</strong> ({{category}} · {{location}}) को <strong>{{department}}</strong> विभाग को सौंपा गया है।</p><p>प्राथमिकता: <strong>{{priority}}</strong> · SLA लक्ष्य: {{slaDue}}</p>",
        textBody:
          "नमस्ते {{recipientName}}, आपकी शिकायत {{ticketId}} ({{category}}) {{department}} में दर्ज हो गई है। SLA: {{slaDue}}.",
        smsBody: "Campus CMS: शिकायत {{ticketId}} दर्ज। विभाग: {{department}}.",
        pushTitle: "शिकायत {{ticketId}} दर्ज",
        pushBody: "{{category}} ({{location}}) - {{department}}.",
      },
      ta: {
        subject: "[{{ticketId}}] புகார் பதிவு செய்யப்பட்டது — {{category}} ({{priority}})",
        htmlBody:
          "<p>வணக்கம் <strong>{{recipientName}}</strong>,</p><p>உங்கள் புகார் <strong>{{ticketId}}</strong> ({{category}} · {{location}}) <strong>{{department}}</strong> துறைக்கு ஒதுக்கப்பட்டுள்ளது.</p><p>முன்னுரிமை: <strong>{{priority}}</strong> · SLA இலக்கு: {{slaDue}}</p>",
        textBody:
          "வணக்கம் {{recipientName}}, புகார் {{ticketId}} ({{category}}) {{department}} துறையில் பதிவு செய்யப்பட்டது. SLA: {{slaDue}}.",
        smsBody: "Campus CMS: புகார் {{ticketId}} பதிவு செய்யப்பட்டது. துறை: {{department}}.",
        pushTitle: "புகார் {{ticketId}} பதிவு",
        pushBody: "{{category}} ({{location}}) - {{department}}.",
      },
    },
  },
  {
    templateKey: "status_updated",
    name: "Complaint Status Updated",
    description: "Sent whenever a complaint status changes or is resolved.",
    eventType: "status_updated",
    variables: ["recipientName", "ticketId", "status", "assignee", "note", "actionUrl"],
    enabled: true,
    updatedBy: "System",
    locales: {
      en: {
        subject: "[{{ticketId}}] Status Updated to {{status}}",
        htmlBody:
          "<p>Hello <strong>{{recipientName}}</strong>,</p><p>Ticket <strong>{{ticketId}}</strong> is now <strong>{{status}}</strong> (handled by {{assignee}}).</p><p>Update Note: {{note}}</p><p><a href=\"{{actionUrl}}\">View Details</a></p>",
        textBody:
          "Hello {{recipientName}}, ticket {{ticketId}} status changed to {{status}} by {{assignee}}. Note: {{note}}",
        smsBody: "Campus CMS: Ticket {{ticketId}} is now {{status}}. {{note}}",
        pushTitle: "Ticket {{ticketId}}: {{status}}",
        pushBody: "Updated by {{assignee}} — {{note}}",
      },
      kn: {
        subject: "[{{ticketId}}] ಸ್ಥಿತಿ ನವೀಕರಿಸಲಾಗಿದೆ: {{status}}",
        htmlBody:
          "<p>ನಮಸ್ಕಾರ <strong>{{recipientName}}</strong>,</p><p>ಟಿಕೆಟ್ <strong>{{ticketId}}</strong> ಈಗ <strong>{{status}}</strong> ಸ್ಥಿತಿಯಲ್ಲಿದೆ ({{assignee}}).</p><p>ಟಿಪ್ಪಣಿ: {{note}}</p>",
        textBody: "ಟಿಕೆಟ್ {{ticketId}} ಸ್ಥಿತಿ {{status}} ಗೆ ಬದಲಾಗಿದೆ. ಟಿಪ್ಪಣಿ: {{note}}",
        smsBody: "Campus CMS: ಟಿಕೆಟ್ {{ticketId}} ಸ್ಥಿತಿ: {{status}}.",
        pushTitle: "ಟಿಕೆಟ್ {{ticketId}}: {{status}}",
        pushBody: "{{assignee}} — {{note}}",
      },
      hi: {
        subject: "[{{ticketId}}] स्थिति अपडेट: {{status}}",
        htmlBody:
          "<p>नमस्ते <strong>{{recipientName}}</strong>,</p><p>टिकट <strong>{{ticketId}}</strong> अब <strong>{{status}}</strong> है ({{assignee}}).</p><p>टिप्पणी: {{note}}</p>",
        textBody: "टिकट {{ticketId}} की स्थिति {{status}} हो गई है। टिप्पणी: {{note}}",
        smsBody: "Campus CMS: टिकट {{ticketId}} अब {{status}} है।",
        pushTitle: "टिकट {{ticketId}}: {{status}}",
        pushBody: "{{assignee}} — {{note}}",
      },
      ta: {
        subject: "[{{ticketId}}] நிலை புதுப்பிக்கப்பட்டது: {{status}}",
        htmlBody:
          "<p>வணக்கம் <strong>{{recipientName}}</strong>,</p><p>டிக்கெட் <strong>{{ticketId}}</strong> இப்போது <strong>{{status}}</strong> நிலையில் உள்ளது ({{assignee}}).</p><p>குறிப்பு: {{note}}</p>",
        textBody: "டிக்கெட் {{ticketId}} நிலை {{status}} என புதுப்பிக்கப்பட்டது. குறிப்பு: {{note}}",
        smsBody: "Campus CMS: டிக்கெட் {{ticketId}} நிலை: {{status}}.",
        pushTitle: "டிக்கெட் {{ticketId}}: {{status}}",
        pushBody: "{{assignee}} — {{note}}",
      },
    },
  },
  {
    templateKey: "assigned",
    name: "Ticket Assigned to Officer",
    description: "Sent when a complaint is assigned or re-assigned to a coordinator or HOD.",
    eventType: "assigned",
    variables: ["recipientName", "ticketId", "category", "priority", "location", "reason", "slaDue"],
    enabled: true,
    updatedBy: "System",
    locales: {
      en: {
        subject: "[{{ticketId}}] Assigned to You — {{category}} ({{priority}})",
        htmlBody:
          "<p>Hello <strong>{{recipientName}}</strong>,</p><p>Ticket <strong>{{ticketId}}</strong> ({{category}} · {{location}}) has been assigned to you.</p><p>Priority: <strong>{{priority}}</strong> · SLA Due: {{slaDue}}</p><p>Assignment Reason: {{reason}}</p>",
        textBody: "Ticket {{ticketId}} ({{category}}, {{priority}}) assigned to {{recipientName}}. SLA: {{slaDue}}. Reason: {{reason}}",
        smsBody: "Campus CMS: Ticket {{ticketId}} ({{priority}}) assigned to you. SLA: {{slaDue}}.",
        pushTitle: "Assigned: {{ticketId}}",
        pushBody: "{{category}} ({{priority}}) · {{location}}",
      },
      kn: {
        subject: "[{{ticketId}}] ನಿಮಗೆ ನಿಯೋಜಿಸಲಾಗಿದೆ — {{category}}",
        htmlBody:
          "<p>ನಮಸ್ಕಾರ <strong>{{recipientName}}</strong>,</p><p>ಟಿಕೆಟ್ <strong>{{ticketId}}</strong> ({{category}} · {{location}}) ನಿಮಗೆ ನಿಯೋಜಿಸಲಾಗಿದೆ. SLA: {{slaDue}}</p>",
        textBody: "ಟಿಕೆಟ್ {{ticketId}} ನಿಮಗೆ ನಿಯೋಜಿಸಲಾಗಿದೆ. SLA: {{slaDue}}.",
        smsBody: "Campus CMS: ಟಿಕೆಟ್ {{ticketId}} ನಿಮಗೆ ನಿಯೋಜಿಸಲಾಗಿದೆ.",
        pushTitle: "ನಿಯೋಜನೆ: {{ticketId}}",
        pushBody: "{{category}} ({{priority}}) · {{location}}",
      },
      hi: {
        subject: "[{{ticketId}}] आपको सौंपा गया — {{category}}",
        htmlBody:
          "<p>नमस्ते <strong>{{recipientName}}</strong>,</p><p>टिकट <strong>{{ticketId}}</strong> ({{category}} · {{location}}) आपको सौंपा गया है। SLA: {{slaDue}}</p>",
        textBody: "टिकट {{ticketId}} आपको सौंपा गया है। SLA: {{slaDue}}.",
        smsBody: "Campus CMS: टिकट {{ticketId}} आपको सौंपा गया है।",
        pushTitle: "नियुक्ति: {{ticketId}}",
        pushBody: "{{category}} ({{priority}}) · {{location}}",
      },
      ta: {
        subject: "[{{ticketId}}] உங்களுக்கு ஒதுக்கப்பட்டது — {{category}}",
        htmlBody:
          "<p>வணக்கம் <strong>{{recipientName}}</strong>,</p><p>டிக்கெட் <strong>{{ticketId}}</strong> ({{category}} · {{location}}) உங்களுக்கு ஒதுக்கப்பட்டுள்ளது. SLA: {{slaDue}}</p>",
        textBody: "டிக்கெட் {{ticketId}} உங்களுக்கு ஒதுக்கப்பட்டுள்ளது. SLA: {{slaDue}}.",
        smsBody: "Campus CMS: டிக்கெட் {{ticketId}} உங்களுக்கு ஒதுக்கப்பட்டது.",
        pushTitle: "ஒதுக்கீடு: {{ticketId}}",
        pushBody: "{{category}} ({{priority}}) · {{location}}",
      },
    },
  },
  {
    templateKey: "sla_warning",
    name: "SLA Breach Risk Warning",
    description: "Sent when a ticket is predicted to breach SLA within the warning horizon.",
    eventType: "sla_warning",
    variables: ["recipientName", "ticketId", "category", "slaDue", "riskPercent"],
    enabled: true,
    updatedBy: "System",
    locales: {
      en: {
        subject: "[SLA Warning] Ticket {{ticketId}} at {{riskPercent}}% breach risk",
        htmlBody:
          "<p>Hello <strong>{{recipientName}}</strong>,</p><p>Ticket <strong>{{ticketId}}</strong> ({{category}}) is projected at <strong>{{riskPercent}}%</strong> SLA breach risk before {{slaDue}}. Please prioritize resolution.</p>",
        textBody: "SLA Warning: Ticket {{ticketId}} ({{category}}) has {{riskPercent}}% breach risk before {{slaDue}}.",
        smsBody: "SLA Warning: Ticket {{ticketId}} at {{riskPercent}}% risk. Due: {{slaDue}}.",
        pushTitle: "SLA Warning: {{ticketId}}",
        pushBody: "{{riskPercent}}% breach risk before {{slaDue}}.",
      },
      kn: {
        subject: "[SLA ಎಚ್ಚರಿಕೆ] ಟಿಕೆಟ್ {{ticketId}} — {{riskPercent}}% ಅಪಾಯ",
        htmlBody:
          "<p>ನಮಸ್ಕಾರ <strong>{{recipientName}}</strong>,</p><p>ಟಿಕೆಟ್ <strong>{{ticketId}}</strong> ({{category}}) {{slaDue}} ಒಳಗೆ SLA ಉಲ್ಲಂಘನೆ ಅಪಾಯದಲ್ಲಿದೆ ({{riskPercent}}%).</p>",
        textBody: "SLA ಎಚ್ಚರಿಕೆ: ಟಿಕೆಟ್ {{ticketId}} ({{riskPercent}}%). ಕೊನೆಯ ಸಮಯ: {{slaDue}}.",
        smsBody: "SLA ಎಚ್ಚರಿಕೆ: ಟಿಕೆಟ್ {{ticketId}} ({{riskPercent}}%).",
        pushTitle: "SLA ಎಚ್ಚರಿಕೆ: {{ticketId}}",
        pushBody: "{{riskPercent}}% ಅಪಾಯ · {{slaDue}}",
      },
      hi: {
        subject: "[SLA चेतावनी] टिकट {{ticketId}} — {{riskPercent}}% जोखिम",
        htmlBody:
          "<p>नमस्ते <strong>{{recipientName}}</strong>,</p><p>टिकट <strong>{{ticketId}}</strong> ({{category}}) में {{slaDue}} से पहले SLA उल्लंघन का <strong>{{riskPercent}}%</strong> जोखिम है।</p>",
        textBody: "SLA चेतावनी: टिकट {{ticketId}} में {{riskPercent}}% जोखिम है। समय सीमा: {{slaDue}}.",
        smsBody: "SLA चेतावनी: टिकट {{ticketId}} ({{riskPercent}}% जोखिम)।",
        pushTitle: "SLA चेतावनी: {{ticketId}}",
        pushBody: "{{riskPercent}}% जोखिम · {{slaDue}}",
      },
      ta: {
        subject: "[SLA எச்சரிக்கை] டிக்கெட் {{ticketId}} — {{riskPercent}}% ஆபத்து",
        htmlBody:
          "<p>வணக்கம் <strong>{{recipientName}}</strong>,</p><p>டிக்கெட் <strong>{{ticketId}}</strong> ({{category}}) {{slaDue}} க்குள் SLA மீறல் ஆபத்தில் ({{riskPercent}}%) உள்ளது.</p>",
        textBody: "SLA எச்சரிக்கை: டிக்கெட் {{ticketId}} ({{riskPercent}}%). காலக்கெடு: {{slaDue}}.",
        smsBody: "SLA எச்சரிக்கை: டிக்கெட் {{ticketId}} ({{riskPercent}}%).",
        pushTitle: "SLA எச்சரிக்கை: {{ticketId}}",
        pushBody: "{{riskPercent}}% ஆபத்து · {{slaDue}}",
      },
    },
  },
  {
    templateKey: "sos_alert",
    name: "Emergency SOS Alert",
    description: "Urgent multi-channel broadcast bypassing quiet hours.",
    eventType: "sos_alert",
    variables: ["recipientName", "ticketId", "sosType", "location", "description"],
    enabled: true,
    updatedBy: "System",
    locales: {
      en: {
        subject: "🚨 EMERGENCY SOS [{{ticketId}}] — {{sosType}} at {{location}}",
        htmlBody:
          "<p style=\"color:#b91c1c;font-weight:700;\">IMMEDIATE ACTION REQUIRED</p><p>Emergency SOS <strong>{{ticketId}}</strong> ({{sosType}}) reported at <strong>{{location}}</strong>.</p><p>Details: {{description}}</p>",
        textBody: "EMERGENCY SOS {{ticketId}} ({{sosType}}) at {{location}}: {{description}}",
        smsBody: "SOS ALERT {{ticketId}}: {{sosType}} at {{location}}. Immediate response required.",
        pushTitle: "🚨 EMERGENCY SOS {{ticketId}}",
        pushBody: "{{sosType}} at {{location}} — Immediate dispatch required!",
      },
      kn: {
        subject: "🚨 ತುರ್ತು SOS [{{ticketId}}] — {{sosType}} ({{location}})",
        htmlBody:
          "<p style=\"color:#b91c1c;font-weight:700;\">ತಕ್ಷಣದ ಕ್ರಮ ಅಗತ್ಯವಿದೆ</p><p>ತುರ್ತು SOS <strong>{{ticketId}}</strong> ({{sosType}}) ಸ್ಥಳ: <strong>{{location}}</strong>. ವಿವರ: {{description}}</p>",
        textBody: "ತುರ್ತು SOS {{ticketId}} ({{sosType}}) - {{location}}: {{description}}",
        smsBody: "ತುರ್ತು SOS {{ticketId}}: {{sosType}} - {{location}}.",
        pushTitle: "🚨 ತುರ್ತು SOS {{ticketId}}",
        pushBody: "{{sosType}} · {{location}}",
      },
      hi: {
        subject: "🚨 आपातकालीन SOS [{{ticketId}}] — {{sosType}} ({{location}})",
        htmlBody:
          "<p style=\"color:#b91c1c;font-weight:700;\">तत्काल कार्रवाई आवश्यक</p><p>आपातकालीन SOS <strong>{{ticketId}}</strong> ({{sosType}}) स्थान: <strong>{{location}}</strong>। विवरण: {{description}}</p>",
        textBody: "आपातकालीन SOS {{ticketId}} ({{sosType}}) - {{location}}: {{description}}",
        smsBody: "SOS अलर्ट {{ticketId}}: {{sosType}} - {{location}}.",
        pushTitle: "🚨 आपातकालीन SOS {{ticketId}}",
        pushBody: "{{sosType}} · {{location}}",
      },
      ta: {
        subject: "🚨 அவசர SOS [{{ticketId}}] — {{sosType}} ({{location}})",
        htmlBody:
          "<p style=\"color:#b91c1c;font-weight:700;\">உடனடி நடவடிக்கை தேவை</p><p>அவசர SOS <strong>{{ticketId}}</strong> ({{sosType}}) இடம்: <strong>{{location}}</strong>. விவரம்: {{description}}</p>",
        textBody: "அவசர SOS {{ticketId}} ({{sosType}}) - {{location}}: {{description}}",
        smsBody: "அவசர SOS {{ticketId}}: {{sosType}} - {{location}}.",
        pushTitle: "🚨 அவசர SOS {{ticketId}}",
        pushBody: "{{sosType}} · {{location}}",
      },
    },
  },
  {
    templateKey: "digest_officer",
    name: "Officer Daily / Weekly Digest",
    description: "Summary email for coordinators, HODs & admins covering pending, at-risk & overdue tickets.",
    eventType: "digest",
    variables: ["recipientName", "frequencyLabel", "pendingCount", "atRiskCount", "overdueCount", "digestHtmlBlock", "digestTextBlock"],
    enabled: true,
    updatedBy: "System",
    locales: {
      en: {
        subject: "Campus CMS {{frequencyLabel}} Officer Digest — {{overdueCount}} Overdue · {{atRiskCount}} At-Risk",
        htmlBody:
          "<p>Hello <strong>{{recipientName}}</strong>,</p><p>Here is your <strong>{{frequencyLabel}}</strong> workload summary: <strong>{{pendingCount}}</strong> pending, <strong>{{atRiskCount}}</strong> at-risk, and <strong>{{overdueCount}}</strong> overdue tickets.</p>{{digestHtmlBlock}}",
        textBody:
          "Hello {{recipientName}}, {{frequencyLabel}} Officer Digest: {{pendingCount}} pending, {{atRiskCount}} at-risk, {{overdueCount}} overdue.\n{{digestTextBlock}}",
        smsBody: "CMS {{frequencyLabel}} Digest: {{pendingCount}} pending, {{atRiskCount}} at-risk, {{overdueCount}} overdue.",
        pushTitle: "{{frequencyLabel}} Officer Digest",
        pushBody: "{{pendingCount}} pending · {{atRiskCount}} at-risk · {{overdueCount}} overdue.",
      },
      kn: {
        subject: "Campus CMS {{frequencyLabel}} ಅಧಿಕಾರಿ ಸಾರಾಂಶ — {{overdueCount}} ಬಾಕಿ",
        htmlBody:
          "<p>ನಮಸ್ಕಾರ <strong>{{recipientName}}</strong>,</p><p>ನಿಮ್ಮ <strong>{{frequencyLabel}}</strong> ಸಾರಾಂಶ: ಬಾಕಿ {{pendingCount}}, ಅಪಾಯದಲ್ಲಿ {{atRiskCount}}, ಮೀರಿದವು {{overdueCount}}.</p>{{digestHtmlBlock}}",
        textBody: "{{frequencyLabel}} ಸಾರಾಂಶ: ಬಾಕಿ {{pendingCount}}, ಅಪಾಯದಲ್ಲಿ {{atRiskCount}}, ಮೀರಿದವು {{overdueCount}}.\n{{digestTextBlock}}",
        smsBody: "CMS ಸಾರಾಂಶ: ಬಾಕಿ {{pendingCount}}, ಮೀರಿದವು {{overdueCount}}.",
        pushTitle: "{{frequencyLabel}} ಅಧಿಕಾರಿ ಸಾರಾಂಶ",
        pushBody: "ಬಾಕಿ {{pendingCount}} · ಅಪಾಯ {{atRiskCount}} · ಮೀರಿದವು {{overdueCount}}",
      },
      hi: {
        subject: "Campus CMS {{frequencyLabel}} अधिकारी सारांश — {{overdueCount}} अतिदेय",
        htmlBody:
          "<p>नमस्ते <strong>{{recipientName}}</strong>,</p><p>आपका <strong>{{frequencyLabel}}</strong> सारांश: लंबित {{pendingCount}}, जोखिम में {{atRiskCount}}, अतिदेय {{overdueCount}}।</p>{{digestHtmlBlock}}",
        textBody: "{{frequencyLabel}} सारांश: लंबित {{pendingCount}}, जोखिम {{atRiskCount}}, अतिदेय {{overdueCount}}.\n{{digestTextBlock}}",
        smsBody: "CMS सारांश: लंबित {{pendingCount}}, अतिदेय {{overdueCount}}.",
        pushTitle: "{{frequencyLabel}} अधिकारी सारांश",
        pushBody: "लंबित {{pendingCount}} · जोखिम {{atRiskCount}} · अतिदेय {{overdueCount}}",
      },
      ta: {
        subject: "Campus CMS {{frequencyLabel}} அதிகாரி சுருக்கம் — {{overdueCount}} காலாவதி",
        htmlBody:
          "<p>வணக்கம் <strong>{{recipientName}}</strong>,</p><p>உங்கள் <strong>{{frequencyLabel}}</strong> சுருக்கம்: நிலுவை {{pendingCount}}, ஆபத்து {{atRiskCount}}, காலாவதி {{overdueCount}}.</p>{{digestHtmlBlock}}",
        textBody: "{{frequencyLabel}} சுருக்கம்: நிலுவை {{pendingCount}}, ஆபத்து {{atRiskCount}}, காலாவதி {{overdueCount}}.\n{{digestTextBlock}}",
        smsBody: "CMS சுருக்கம்: நிலுவை {{pendingCount}}, காலாவதி {{overdueCount}}.",
        pushTitle: "{{frequencyLabel}} அதிகாரி சுருக்கம்",
        pushBody: "நிலுவை {{pendingCount}} · ஆபத்து {{atRiskCount}} · காலாவதி {{overdueCount}}",
      },
    },
  },
  {
    templateKey: "digest_student",
    name: "Student Daily / Weekly Status Digest",
    description: "Status update digest for students, faculty & parents.",
    eventType: "digest",
    variables: ["recipientName", "frequencyLabel", "updatedCount", "digestHtmlBlock", "digestTextBlock"],
    enabled: true,
    updatedBy: "System",
    locales: {
      en: {
        subject: "Campus CMS {{frequencyLabel}} Update — {{updatedCount}} Complaint Status Updates",
        htmlBody:
          "<p>Hello <strong>{{recipientName}}</strong>,</p><p>You have <strong>{{updatedCount}}</strong> complaint status update(s) in this <strong>{{frequencyLabel}}</strong> digest.</p>{{digestHtmlBlock}}",
        textBody: "Hello {{recipientName}}, {{updatedCount}} complaint update(s) in your {{frequencyLabel}} digest.\n{{digestTextBlock}}",
        smsBody: "CMS {{frequencyLabel}} Update: {{updatedCount}} ticket status updates.",
        pushTitle: "{{frequencyLabel}} Complaint Digest",
        pushBody: "{{updatedCount}} ticket status update(s) ready.",
      },
      kn: {
        subject: "Campus CMS {{frequencyLabel}} ನವೀಕರಣ — {{updatedCount}} ದೂರು ಸ್ಥಿತಿಗಳು",
        htmlBody:
          "<p>ನಮಸ್ಕಾರ <strong>{{recipientName}}</strong>,</p><p>ನಿಮ್ಮ {{frequencyLabel}} ಸಾರಾಂಶದಲ್ಲಿ <strong>{{updatedCount}}</strong> ದೂರು ಸ್ಥಿತಿ ನವೀಕರಣಗಳಿವೆ.</p>{{digestHtmlBlock}}",
        textBody: "{{updatedCount}} ದೂರು ಸ್ಥಿತಿ ನವೀಕರಣಗಳು.\n{{digestTextBlock}}",
        smsBody: "CMS ನವೀಕರಣ: {{updatedCount}} ದೂರು ಸ್ಥಿತಿಗಳು.",
        pushTitle: "{{frequencyLabel}} ದೂರು ಸಾರಾಂಶ",
        pushBody: "{{updatedCount}} ಸ್ಥಿತಿ ನವೀಕರಣಗಳು",
      },
      hi: {
        subject: "Campus CMS {{frequencyLabel}} अपडेट — {{updatedCount}} शिकायत स्थिति अपडेट",
        htmlBody:
          "<p>नमस्ते <strong>{{recipientName}}</strong>,</p><p>आपके {{frequencyLabel}} सारांश में <strong>{{updatedCount}}</strong> शिकायत अपडेट हैं।</p>{{digestHtmlBlock}}",
        textBody: "{{updatedCount}} शिकायत स्थिति अपडेट।\n{{digestTextBlock}}",
        smsBody: "CMS अपडेट: {{updatedCount}} शिकायत स्थिति अपडेट।",
        pushTitle: "{{frequencyLabel}} शिकायत सारांश",
        pushBody: "{{updatedCount}} स्थिति अपडेट",
      },
      ta: {
        subject: "Campus CMS {{frequencyLabel}} புதுப்பிப்பு — {{updatedCount}} புகார் நிலைகள்",
        htmlBody:
          "<p>வணக்கம் <strong>{{recipientName}}</strong>,</p><p>உங்கள் {{frequencyLabel}} சுருக்கத்தில் <strong>{{updatedCount}}</strong> புகார் நிலை புதுப்பிப்புகள் உள்ளன.</p>{{digestHtmlBlock}}",
        textBody: "{{updatedCount}} புகார் நிலை புதுப்பிப்புகள்.\n{{digestTextBlock}}",
        smsBody: "CMS புதுப்பிப்பு: {{updatedCount}} புகார் நிலைகள்.",
        pushTitle: "{{frequencyLabel}} புகார் சுருக்கம்",
        pushBody: "{{updatedCount}} நிலை புதுப்பிப்புகள்",
      },
    },
  },
];

export async function ensureDefaultTemplates(): Promise<void> {
  for (const tpl of DEFAULT_NOTIFICATION_TEMPLATES) {
    const exists = await NotificationTemplate.findOne({ templateKey: tpl.templateKey }).lean();
    if (!exists) {
      await NotificationTemplate.create(tpl);
    }
  }
}

export function renderTemplate(
  template: Pick<INotificationTemplate, "templateKey" | "locales">,
  locale: NotificationLocale = "en",
  variables: Record<string, unknown> = {},
  trackingPixelUrl?: string
): RenderedTemplateResult {
  const effectiveLocale: NotificationLocale = template.locales?.[locale] ? locale : "en";
  const localePack: INotificationTemplateLocale =
    template.locales?.[effectiveLocale] || template.locales?.en;

  const missing = new Set<string>();
  const subject = interpolateString(localePack?.subject || "", variables, { missingOut: missing });
  const rawHtml = interpolateString(localePack?.htmlBody || "", variables, {
    htmlEscape: true,
    missingOut: missing,
  });
  const htmlBody = wrapEmailLayout(subject || template.templateKey, rawHtml, trackingPixelUrl);
  const textBody = interpolateString(localePack?.textBody || "", variables, { missingOut: missing });
  const smsBody = interpolateString(localePack?.smsBody || "", variables, { missingOut: missing });
  const pushTitle = interpolateString(localePack?.pushTitle || subject, variables, {
    missingOut: missing,
  });
  const pushBody = interpolateString(localePack?.pushBody || textBody, variables, {
    missingOut: missing,
  });

  return {
    templateKey: template.templateKey,
    locale: effectiveLocale,
    subject,
    htmlBody,
    textBody,
    smsBody,
    pushTitle,
    pushBody,
    missingVariables: Array.from(missing),
  };
}
