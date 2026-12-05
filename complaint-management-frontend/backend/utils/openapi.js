function buildOpenApiSpec(baseUrl = "http://localhost:5000") {
  return {
    openapi: "3.0.3",
    info: {
      title: "Smart Campus CMS & Governance Platform API",
      version: "4.0.0",
      description:
        "Comprehensive REST & SSE API for AI-driven Grievance Redressal, SOS Emergency Dispatch, SLA Working-Day Escalation, 2FA/SSO Security, Asset/Budget Governance, NBA/NAAC/IQAC Compliance, and Cloud Disaster Recovery.",
    },
    servers: [{ url: baseUrl, description: "Campus CMS Server" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
    },
    paths: {
      "/health": { get: { summary: "System & MongoDB health check", responses: { 200: { description: "Healthy" } } } },
      "/api/auth/login": { post: { summary: "Sign in with optional 2FA TOTP & session tracking", responses: { 200: { description: "JWT & Refresh Token" } } } },
      "/api/auth/sso": { post: { summary: "Sign in via Google or Microsoft Institutional SSO", responses: { 200: { description: "Authenticated via SSO" } } } },
      "/api/auth/2fa/setup": { post: { summary: "Generate TOTP secret & backup codes", security: [{ bearerAuth: [] }], responses: { 200: { description: "2FA Setup URI" } } } },
      "/api/auth/2fa/verify": { post: { summary: "Verify & enable 2FA TOTP", security: [{ bearerAuth: [] }], responses: { 200: { description: "2FA Enabled" } } } },
      "/api/auth/sessions": { get: { summary: "List active sessions & device history", security: [{ bearerAuth: [] }], responses: { 200: { description: "Session list" } } } },
      "/api/complaints": {
        get: { summary: "List complaints (with RBAC/confidential redaction)", responses: { 200: { description: "Complaints array" } } },
        post: { summary: "Submit complaint with NLP, sentiment, QR location & priority matrix", responses: { 201: { description: "Created complaint" } } },
      },
      "/api/sos": { post: { summary: "Trigger Emergency SOS alert", responses: { 201: { description: "Emergency alert dispatched" } } } },
      "/api/public/bulletin": { get: { summary: "Public non-sensitive infrastructure issue bulletin board", responses: { 200: { description: "Public issues" } } } },
      "/api/parent/track": { get: { summary: "Parent/guardian ticket lookup with student consent code", responses: { 200: { description: "Consent-verified status" } } } },
      "/api/ai/chatbot": { post: { summary: "Generative AI grievance & FAQ assistant", responses: { 200: { description: "Assistant reply & optional complaint draft" } } } },
      "/api/ai/inspect-media": { post: { summary: "Image/video infrastructure defect AI inspection", responses: { 200: { description: "Detected visual defect findings" } } } },
      "/api/ai/translate": { post: { summary: "Multilingual complaint translation (EN/KN/HI/TA)", responses: { 200: { description: "Translated output" } } } },
      "/api/appointments": {
        get: { summary: "List counselling/HOD/coordinator appointments", security: [{ bearerAuth: [] }], responses: { 200: { description: "Appointments" } } },
        post: { summary: "Book grievance resolution meeting", security: [{ bearerAuth: [] }], responses: { 201: { description: "Booked appointment" } } },
      },
      "/api/assets": { get: { summary: "Campus equipment & maintenance asset register", responses: { 200: { description: "Assets list" } } } },
      "/api/budgets": { get: { summary: "Department maintenance budgets & expenditure", responses: { 200: { description: "Budget entries" } } } },
      "/api/polls": { get: { summary: "Student campus polls & suggestion portal", responses: { 200: { description: "Polls & suggestions" } } } },
      "/api/campuses": { get: { summary: "Multi-campus platform summary (Super Admin)", responses: { 200: { description: "Campus list & metrics" } } } },
      "/api/compliance/report": { get: { summary: "Generate NAAC / NBA / IQAC institutional compliance report", security: [{ bearerAuth: [] }], responses: { 200: { description: "Compliance report" } } } },
      "/api/ops/metrics": { get: { summary: "Real-time API, latency, memory & error monitoring", security: [{ bearerAuth: [] }], responses: { 200: { description: "Operational metrics" } } } },
      "/api/ops/backup": { get: { summary: "Export SHA-256 verified Disaster Recovery snapshot", security: [{ bearerAuth: [] }], responses: { 200: { description: "DR snapshot JSON" } } } },
      "/api/ops/restore": { post: { summary: "Verify & restore Disaster Recovery snapshot", security: [{ bearerAuth: [] }], responses: { 200: { description: "Restore summary" } } } },
    },
  };
}

function renderSwaggerHtml(specUrl = "/api/docs/openapi.json") {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Campus CMS v4.0 — OpenAPI / Swagger Reference</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, sans-serif; margin: 0; padding: 24px; background: #0f172a; color: #e2e8f0; }
    .wrap { max-width: 980px; margin: 0 auto; }
    header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #334155; padding-bottom: 16px; margin-bottom: 20px; }
    a { color: #38bdf8; }
    .endpoint { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 12px 16px; margin-bottom: 10px; display: flex; gap: 12px; align-items: center; }
    .method { font-weight: 700; font-size: 12px; padding: 4px 10px; border-radius: 999px; min-width: 58px; text-align: center; }
    .GET { background: #0369a1; color: #e0f2fe; }
    .POST { background: #15803d; color: #dcfce7; }
    .PUT, .PATCH { background: #b45309; color: #fef3c7; }
    .DELETE { background: #b91c1c; color: #fee2e2; }
    code { font-family: ui-monospace, SFMono-Regular, monospace; color: #f8fafc; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1 style="margin:0;font-size:22px;">Smart Campus CMS &amp; Governance API (OpenAPI 3.0.3)</h1>
        <p style="margin:4px 0 0;color:#94a3b8;">Spec JSON: <a href="${specUrl}">${specUrl}</a></p>
      </div>
      <a href="/">← Back to Workspace</a>
    </header>
    <div id="list">Loading API specification…</div>
  </div>
  <script>
    fetch(${JSON.stringify(specUrl)})
      .then(r => r.json())
      .then(spec => {
        const list = document.getElementById("list");
        list.innerHTML = "";
        Object.entries(spec.paths || {}).forEach(([p, ops]) => {
          Object.entries(ops).forEach(([method, meta]) => {
            const row = document.createElement("div");
            row.className = "endpoint";
            const badge = document.createElement("span");
            badge.className = "method " + method.toUpperCase();
            badge.textContent = method.toUpperCase();
            const pathEl = document.createElement("code");
            pathEl.textContent = p;
            const desc = document.createElement("span");
            desc.style.color = "#cbd5e1";
            desc.textContent = meta.summary || "";
            row.append(badge, pathEl, desc);
            list.appendChild(row);
          });
        });
      });
  </script>
</body>
</html>`;
}

module.exports = { buildOpenApiSpec, renderSwaggerHtml };
