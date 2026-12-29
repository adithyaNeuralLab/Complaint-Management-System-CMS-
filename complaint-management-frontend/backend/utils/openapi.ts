export interface OpenApiSpec {
  openapi: string;
  info: {
    title: string;
    version: string;
    description: string;
  };
  servers: Array<{ url: string; description: string }>;
  components: {
    securitySchemes: Record<string, unknown>;
    headers: Record<string, unknown>;
    schemas: Record<string, unknown>;
  };
  paths: Record<string, Record<string, unknown>>;
}

export function buildOpenApiSpec(baseUrl = "http://localhost:5000"): OpenApiSpec {
  const errorResponseRef = { $ref: "#/components/schemas/ErrorResponse" };
  const standardErrors = {
    400: {
      description: "Validation error",
      content: { "application/json": { schema: errorResponseRef } },
    },
    401: {
      description: "Authentication required or invalid token",
      content: { "application/json": { schema: errorResponseRef } },
    },
    403: {
      description: "Forbidden (RBAC)",
      content: { "application/json": { schema: errorResponseRef } },
    },
    404: {
      description: "Resource not found",
      content: { "application/json": { schema: errorResponseRef } },
    },
    409: {
      description: "Conflict",
      content: { "application/json": { schema: errorResponseRef } },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: errorResponseRef } },
    },
  };

  return {
    openapi: "3.0.3",
    info: {
      title: "Smart Campus CMS & Governance Platform API",
      version: "5.0.0",
      description:
        "Comprehensive TypeScript REST & SSE API for AI-driven Grievance Redressal, SOS Emergency Dispatch, SLA Working-Day Escalation, 2FA/SSO Security, Asset/Budget Governance, NBA/NAAC/IQAC Compliance, and Cloud Disaster Recovery. Every response includes an X-Request-Id correlation header and consistent structured errors.",
    },
    servers: [{ url: baseUrl, description: "Campus CMS Server" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
      headers: {
        XRequestId: {
          description:
            "Correlation ID echoed from incoming X-Request-Id header or auto-generated UUIDv4",
          schema: { type: "string" },
        },
      },
      schemas: {
        ErrorDetail: {
          type: "object",
          properties: {
            field: { type: "string", example: "body.email" },
            message: { type: "string", example: "Please provide a valid email address" },
            code: { type: "string", example: "invalid_string" },
          },
        },
        ErrorResponse: {
          type: "object",
          required: ["success", "code", "message", "details"],
          properties: {
            success: { type: "boolean", example: false },
            code: {
              type: "string",
              enum: [
                "VALIDATION_ERROR",
                "AUTH_ERROR",
                "FORBIDDEN",
                "NOT_FOUND",
                "CONFLICT",
                "ACCOUNT_LOCKED",
                "RATE_LIMIT_EXCEEDED",
                "SERVICE_UNAVAILABLE",
                "INTERNAL_ERROR",
              ],
            },
            message: { type: "string", example: "Request validation failed" },
            details: {
              type: "array",
              items: { $ref: "#/components/schemas/ErrorDetail" },
            },
          },
        },
        LivenessResponse: {
          type: "object",
          properties: {
            status: { type: "string", example: "alive" },
            service: { type: "string", example: "campus-cms-backend" },
            version: { type: "string", example: "4.2.0" },
            uptimeSeconds: { type: "integer" },
            timestamp: { type: "string", format: "date-time" },
          },
        },
        ReadinessResponse: {
          type: "object",
          properties: {
            status: { type: "string", enum: ["ready", "not_ready"] },
            checks: {
              type: "object",
              properties: {
                database: { type: "string", enum: ["connected", "disconnected"] },
                shuttingDown: { type: "boolean" },
                activeSseClients: { type: "integer" },
              },
            },
            uptimeSeconds: { type: "integer" },
            timestamp: { type: "string", format: "date-time" },
            error: { type: "string", nullable: true },
          },
        },
      },
    },
    paths: {
      "/api/health/live": {
        get: {
          summary: "Kubernetes/Docker liveness probe (process & event loop responsive)",
          responses: {
            200: {
              description: "Process alive",
              content: {
                "application/json": { schema: { $ref: "#/components/schemas/LivenessResponse" } },
              },
            },
          },
        },
      },
      "/api/health/ready": {
        get: {
          summary: "Kubernetes/Docker readiness probe (MongoDB connected & not draining)",
          responses: {
            200: {
              description: "Ready to accept traffic",
              content: {
                "application/json": { schema: { $ref: "#/components/schemas/ReadinessResponse" } },
              },
            },
            503: {
              description: "Not ready (database disconnected or server shutting down)",
              content: {
                "application/json": { schema: { $ref: "#/components/schemas/ReadinessResponse" } },
              },
            },
          },
        },
      },
      "/health": {
        get: {
          summary: "Legacy combined system & MongoDB health check",
          responses: { 200: { description: "Healthy" }, 503: { description: "Degraded" } },
        },
      },
      "/api/auth/register": {
        post: {
          summary: "Register a Student or Faculty account (Zod-validated)",
          responses: {
            201: { description: "Account created with JWT & Refresh Token" },
            400: standardErrors[400],
            409: standardErrors[409],
          },
        },
      },
      "/api/auth/login": {
        post: {
          summary: "Sign in with optional 2FA TOTP & session tracking (Zod-validated)",
          responses: {
            200: { description: "JWT & Refresh Token" },
            400: standardErrors[400],
            401: standardErrors[401],
          },
        },
      },
      "/api/auth/sso": {
        post: {
          summary: "Sign in via Google or Microsoft Institutional SSO",
          responses: {
            200: { description: "Authenticated via SSO" },
            400: standardErrors[400],
            403: standardErrors[403],
          },
        },
      },
      "/api/auth/2fa/setup": {
        post: {
          summary: "Generate TOTP secret & backup codes",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "2FA Setup URI" }, 401: standardErrors[401] },
        },
      },
      "/api/auth/2fa/verify": {
        post: {
          summary: "Verify & enable 2FA TOTP",
          security: [{ bearerAuth: [] }],
          responses: {
            200: { description: "2FA Enabled" },
            400: standardErrors[400],
            401: standardErrors[401],
          },
        },
      },
      "/api/auth/sessions": {
        get: {
          summary: "List active sessions & device history",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Session list" }, 401: standardErrors[401] },
        },
      },
      "/api/complaints": {
        get: {
          summary: "List complaints (with RBAC/confidential redaction)",
          responses: { 200: { description: "Complaints array" }, 400: standardErrors[400] },
        },
        post: {
          summary: "Submit complaint with NLP, sentiment, QR location & priority matrix",
          responses: {
            201: { description: "Created complaint" },
            400: standardErrors[400],
            409: standardErrors[409],
          },
        },
      },
      "/api/sos": {
        post: {
          summary: "Trigger Emergency SOS alert (Zod-validated)",
          responses: {
            201: { description: "Emergency alert dispatched" },
            400: standardErrors[400],
          },
        },
      },
      "/api/public/bulletin": {
        get: {
          summary: "Public non-sensitive infrastructure issue bulletin board",
          responses: { 200: { description: "Public issues" } },
        },
      },
      "/api/parent/track": {
        get: {
          summary: "Parent/guardian ticket lookup with student consent code (Zod-validated)",
          responses: {
            200: { description: "Consent-verified status" },
            400: standardErrors[400],
            403: standardErrors[403],
          },
        },
      },
      "/api/ai/chatbot": {
        post: {
          summary: "RAG-powered AI grievance & FAQ assistant with multi-turn memory, PII masking, prompt-injection guardrails & optional SSE streaming",
          responses: {
            200: { description: "JSON reply with source citations & sessionId, or text/event-stream SSE token stream when stream=true" },
            400: standardErrors[400],
          },
        },
      },
      "/api/ai/suggest-reply": {
        post: {
          summary: "Draft a polite, policy-aligned editable officer response using RAG & LLM/nlpEngine fallback",
          security: [{ bearerAuth: [] }],
          responses: {
            200: { description: "Suggested reply draft with campus policy & KB citations" },
            400: standardErrors[400],
            401: standardErrors[401],
            403: standardErrors[403],
          },
        },
      },
      "/api/ai/status": {
        get: {
          summary: "Inspect active LLM provider, external AI toggle, PII masking & RAG index stats (no secrets)",
          responses: { 200: { description: "AI runtime & RAG status" } },
        },
      },
      "/api/ai/rag/reindex": {
        post: {
          summary: "Recompute embeddings and refresh RAG vector index (KB articles, resolved complaints & policies)",
          security: [{ bearerAuth: [] }],
          responses: {
            200: { description: "Updated RAG index statistics" },
            401: standardErrors[401],
            403: standardErrors[403],
          },
        },
      },
      "/api/triage/clusters": {
        get: {
          summary: "List embedding-based Incident Clusters with master & member tickets",
          responses: { 200: { description: "Incident clusters array" } },
        },
      },
      "/api/triage/clusters/run": {
        post: {
          summary: "Run embedding-based duplicate/near-duplicate clustering across active complaints",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Persisted incident clusters" }, 401: standardErrors[401], 403: standardErrors[403] },
        },
      },
      "/api/triage/clusters/{clusterId}/propagate": {
        post: {
          summary: "Bulk propagate status and resolution feedback from master ticket to all cluster members",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Cluster propagation summary" }, 404: standardErrors[404] },
        },
      },
      "/api/triage/assign": {
        post: {
          summary: "Skill, shift, leave & capacity-aware weighted auto-assignment with 'Why assigned' explanation",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Selected officer, score, and factor breakdown" }, 401: standardErrors[401], 403: standardErrors[403] },
        },
      },
      "/api/triage/at-risk": {
        get: {
          summary: "Logistic-regression SLA breach prediction returning At-Risk coordinator queue",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "At-risk tickets sorted by breach probability" }, 401: standardErrors[401], 403: standardErrors[403] },
        },
      },
      "/api/triage/rescore": {
        post: {
          summary: "Dynamic 6-signal priority re-scoring (sentiment, repeat count, category severity, reporter history, safety keywords, age)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated priority scores and signal breakdowns" }, 401: standardErrors[401], 403: standardErrors[403] },
        },
      },
      "/api/triage/rules": {
        get: {
          summary: "List no-code IF-THEN triage routing rules",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Triage rules array" }, 401: standardErrors[401], 403: standardErrors[403] },
        },
        post: {
          summary: "Create a no-code IF-THEN triage routing rule",
          security: [{ bearerAuth: [] }],
          responses: { 201: { description: "Created triage rule" }, 400: standardErrors[400], 403: standardErrors[403] },
        },
      },
      "/api/triage/rules/simulate": {
        post: {
          summary: "Dry-run test-simulate a draft or saved IF-THEN triage rule against historical tickets",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Simulation match count, rate & matched tickets preview" }, 400: standardErrors[400], 403: standardErrors[403] },
        },
      },
      "/api/triage/evaluate": {
        get: {
          summary: "Evaluate triage models (precision, recall, F1, accuracy & confusion matrix on historical tickets)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Historical model evaluation report" }, 401: standardErrors[401], 403: standardErrors[403] },
        },
      },
      "/api/notifications/preferences": {
        get: {
          summary: "Fetch current user notification preferences (channel toggles per event, quiet hours, language, digest mode)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Notification preferences" }, 401: standardErrors[401] },
        },
        put: {
          summary: "Update current user notification preferences",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated preferences" }, 400: standardErrors[400], 401: standardErrors[401] },
        },
      },
      "/api/notifications/push/vapid-public-key": {
        get: {
          summary: "Return VAPID public key for browser Web Push subscription",
          responses: { 200: { description: "VAPID public key metadata" } },
        },
      },
      "/api/notifications/push/subscribe": {
        post: {
          summary: "Register a browser Web Push subscription for the authenticated user",
          security: [{ bearerAuth: [] }],
          responses: { 201: { description: "Push subscription stored" }, 400: standardErrors[400], 401: standardErrors[401] },
        },
        delete: {
          summary: "Remove a browser Web Push subscription",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Push subscription removed" }, 401: standardErrors[401] },
        },
      },
      "/api/notifications/templates": {
        get: {
          summary: "List multilingual notification templates (EN/KN/HI/TA)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Templates array" }, 401: standardErrors[401] },
        },
        post: {
          summary: "Create a new multilingual notification template (Admin)",
          security: [{ bearerAuth: [] }],
          responses: { 201: { description: "Created template" }, 400: standardErrors[400], 403: standardErrors[403], 409: standardErrors[409] },
        },
      },
      "/api/notifications/templates/preview": {
        post: {
          summary: "Render a live preview of a template in EN/KN/HI/TA with placeholder variables",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Rendered Email HTML, Text, SMS & Push preview" }, 400: standardErrors[400], 403: standardErrors[403] },
        },
      },
      "/api/notifications/delivery-logs": {
        get: {
          summary: "Query notification delivery logs (queued/sent/delivered/opened/failed) with summary metrics",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Delivery logs & KPI summary" }, 401: standardErrors[401] },
        },
      },
      "/api/notifications/track/open/{deliveryId}": {
        get: {
          summary: "1x1 transparent GIF tracking pixel marking email delivery as opened",
          responses: { 200: { description: "image/gif tracking pixel" } },
        },
      },
      "/api/notifications/webhooks/delivery": {
        post: {
          summary: "Provider delivery receipt callback (Twilio, MSG91, WhatsApp Cloud API, generic)",
          responses: { 200: { description: "Updated delivery tracking status" }, 403: standardErrors[403], 404: standardErrors[404] },
        },
      },
      "/api/notifications/queue/stats": {
        get: {
          summary: "Inspect BullMQ/Redis or in-process fallback queue stats, DLQ counts & provider readiness",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Queue & provider metrics" }, 401: standardErrors[401], 403: standardErrors[403] },
        },
      },
      "/api/notifications/failed-jobs": {
        get: {
          summary: "Admin Dead-Letter Queue (Failed Jobs) list",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Failed notification jobs" }, 401: standardErrors[401], 403: standardErrors[403] },
        },
      },
      "/api/notifications/failed-jobs/{dlqId}/retry": {
        post: {
          summary: "Retry a single failed notification job from the Dead-Letter Queue (Admin)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Replayed job status" }, 403: standardErrors[403], 404: standardErrors[404] },
        },
      },
      "/api/notifications/digests/preview": {
        get: {
          summary: "Preview daily or weekly digest email tailored to the signed-in officer or student",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Digest preview & rendered email" }, 401: standardErrors[401] },
        },
      },
      "/api/notifications/digests/run": {
        post: {
          summary: "Run daily or weekly digest batch across eligible users (Admin)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Batch dispatch summary" }, 401: standardErrors[401], 403: standardErrors[403] },
        },
      },
      "/api/notifications/dispatch": {
        post: {
          summary: "Enqueue a templated multi-channel notification through BullMQ / fallback queue",
          security: [{ bearerAuth: [] }],
          responses: { 202: { description: "Queued & suppressed channel results" }, 400: standardErrors[400], 403: standardErrors[403] },
        },
      },
      "/api/collab/tickets/{complaint_id}/presence": {
        get: {
          summary: "List live viewers currently viewing a ticket (REST fallback for Socket.IO presence)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Viewer count & list" }, 401: standardErrors[401], 403: standardErrors[403] },
        },
      },
      "/api/collab/tickets/{complaint_id}/comments/{comment_id}": {
        patch: {
          summary: "Edit a comment and append previous text to immutable edit_history",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated complaint with edit history" }, 403: standardErrors[403], 404: standardErrors[404] },
        },
        delete: {
          summary: "Soft-delete a comment while preserving audit history",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated complaint with deleted marker" }, 403: standardErrors[403], 404: standardErrors[404] },
        },
      },
      "/api/collab/tickets/{complaint_id}/comments/{comment_id}/reactions": {
        post: {
          summary: "Toggle an emoji reaction (👍 ✅ 👀 🙏 🔥 ❤️) on a comment",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated reaction counts" }, 400: standardErrors[400], 403: standardErrors[403] },
        },
      },
      "/api/collab/tickets/{complaint_id}/read": {
        post: {
          summary: "Record read receipt for the ticket thread and broadcast thread:read",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated thread read receipts" }, 401: standardErrors[401] },
        },
      },
      "/api/collab/tickets/{complaint_id}/watch": {
        post: {
          summary: "Follow a ticket as a watcher with notification rules (all | status_only | mentions_only)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated watchers list" }, 401: standardErrors[401] },
        },
        delete: {
          summary: "Unfollow a watched ticket",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated watchers list" }, 401: standardErrors[401] },
        },
      },
      "/api/collab/mentionables": {
        get: {
          summary: "List staff directory for @mention autocomplete",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Staff mentionables list" }, 401: standardErrors[401] },
        },
      },
      "/api/collab/canned-responses": {
        get: {
          summary: "List canned response templates with slash shortcuts (e.g. /closing, /ack)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Canned responses array" }, 401: standardErrors[401] },
        },
        post: {
          summary: "Create a new canned response shortcut (Staff)",
          security: [{ bearerAuth: [] }],
          responses: { 201: { description: "Created canned response" }, 403: standardErrors[403], 409: standardErrors[409] },
        },
      },
      "/api/feedback/survey-templates": {
        get: {
          summary: "Get configurable CSAT/NPS survey questions per category, reopen window & reminder delay",
          responses: { 200: { description: "Survey templates & policy thresholds" } },
        },
        put: {
          summary: "Update per-category survey questions, reopen window days, and reminder hours (Admin)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated survey config" }, 403: standardErrors[403] },
        },
      },
      "/api/feedback/survey-reminders/run": {
        post: {
          summary: "Run automatic CSAT/NPS survey reminder sweep for unrated resolved tickets (Admin)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Reminder sweep summary" }, 403: standardErrors[403] },
        },
      },
      "/api/feedback/anonymous/captcha": {
        get: {
          summary: "Generate a single-use HMAC-signed CAPTCHA challenge for zero-login anonymous submission",
          responses: { 200: { description: "CAPTCHA question and signed challengeToken" } },
        },
      },
      "/api/feedback/anonymous/submit": {
        post: {
          summary: "Submit a truly anonymous complaint without login (CAPTCHA + rate limit + SHA-256 token + AES-256-GCM optional contact)",
          responses: { 201: { description: "One-time tracking token (returned once) & ticket summary" }, 400: standardErrors[400] },
        },
      },
      "/api/feedback/anonymous/track/{token}": {
        get: {
          summary: "Track an anonymous complaint using its one-time tracking token (SHA-256 hash lookup)",
          responses: { 200: { description: "Redacted ticket status & comments" }, 404: standardErrors[404] },
        },
      },
      "/api/feedback/anonymous/reply/{token}": {
        post: {
          summary: "Post an anonymous follow-up comment using the one-time tracking token",
          responses: { 201: { description: "Updated redacted ticket" }, 404: standardErrors[404] },
        },
      },
      "/api/feedback/scorecards": {
        get: {
          summary: "Officer & department scorecards (avg resolution time, CSAT, NPS, reopen rate, SLA compliance, monthly trend & badges)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Scorecards & recognition metrics" }, 403: standardErrors[403] },
        },
      },
      "/api/feedback/recognition": {
        get: {
          summary: "Public opt-in Officer Leaderboard with badges & Student Campus Hero board",
          responses: { 200: { description: "Opt-in leaderboard, Campus Heroes & current user privacy flags" } },
        },
      },
      "/api/feedback/privacy": {
        put: {
          summary: "Update current user opt-in privacy preferences for Officer Leaderboard & Campus Hero board",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated privacy preferences" }, 401: standardErrors[401] },
        },
      },
      "/api/feedback/you-said-we-did": {
        get: {
          summary: "Auto-generated public 'You said, we did' impact showcase of fixed campus issues",
          responses: { 200: { description: "Public impact items & aggregate CSAT/NPS/resolution stats" } },
        },
      },
      "/api/ai/inspect-media": {
        post: {
          summary: "Image/video infrastructure defect AI inspection",
          responses: { 200: { description: "Detected visual defect findings" } },
        },
      },
      "/api/ai/translate": {
        post: {
          summary: "Multilingual complaint translation (EN/KN/HI/TA)",
          responses: { 200: { description: "Translated output" }, 400: standardErrors[400] },
        },
      },
      "/api/appointments": {
        get: {
          summary: "List counselling/HOD/coordinator appointments",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Appointments" } },
        },
        post: {
          summary: "Book grievance resolution meeting (Zod-validated)",
          security: [{ bearerAuth: [] }],
          responses: {
            201: { description: "Booked appointment" },
            400: standardErrors[400],
            401: standardErrors[401],
          },
        },
      },
      "/api/assets": {
        get: {
          summary: "Campus equipment & maintenance asset register",
          responses: { 200: { description: "Assets list" } },
        },
        post: {
          summary: "Register new campus asset (Zod-validated)",
          security: [{ bearerAuth: [] }],
          responses: {
            201: { description: "Created asset" },
            400: standardErrors[400],
            403: standardErrors[403],
          },
        },
      },
      "/api/budgets": {
        get: {
          summary: "Department maintenance budgets & expenditure",
          responses: { 200: { description: "Budget entries" } },
        },
        post: {
          summary: "Log department budget allocation with e-signature (Zod-validated)",
          security: [{ bearerAuth: [] }],
          responses: {
            201: { description: "Budget entry logged" },
            400: standardErrors[400],
            403: standardErrors[403],
          },
        },
      },
      "/api/polls": {
        get: {
          summary: "Student campus polls & suggestion portal",
          responses: { 200: { description: "Polls & suggestions" } },
        },
        post: {
          summary: "Create a campus poll or student suggestion (Zod-validated)",
          security: [{ bearerAuth: [] }],
          responses: {
            201: { description: "Created poll/suggestion" },
            400: standardErrors[400],
          },
        },
      },
      "/api/campuses": {
        get: {
          summary: "Multi-campus platform summary (Super Admin)",
          responses: { 200: { description: "Campus list & metrics" } },
        },
        post: {
          summary: "Register additional campus (Zod-validated)",
          security: [{ bearerAuth: [] }],
          responses: {
            201: { description: "Updated campus list" },
            400: standardErrors[400],
          },
        },
      },
      "/api/compliance/report": {
        get: {
          summary: "Generate NAAC / NBA / IQAC institutional compliance report",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Compliance report" }, 400: standardErrors[400] },
        },
      },
      "/api/ops/metrics": {
        get: {
          summary: "Real-time API, latency, memory & error monitoring",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Operational metrics" } },
        },
      },
      "/api/ops/backup": {
        get: {
          summary: "Export SHA-256 verified Disaster Recovery snapshot",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "DR snapshot JSON" } },
        },
      },
      "/api/ops/restore": {
        post: {
          summary: "Verify & restore Disaster Recovery snapshot (Zod-validated)",
          security: [{ bearerAuth: [] }],
          responses: {
            200: { description: "Restore summary" },
            400: standardErrors[400],
          },
        },
      },
      "/api/analytics/dashboard": {
        get: {
          summary:
            "Enterprise analytics dashboard: MTTR/MTTA, backlog ageing, category/zone & hourly heatmaps, SLA funnel, escalation waterfall, and dept/semester cohorts",
          responses: { 200: { description: "Enterprise dashboard payload" }, 400: standardErrors[400] },
        },
      },
      "/api/analytics/forecast": {
        get: {
          summary:
            "Time-series complaint volume forecast per category with seasonal decomposition, confidence bands, and staffing recommendations",
          responses: { 200: { description: "Forecast & staffing plan" }, 400: standardErrors[400] },
        },
      },
      "/api/analytics/drilldown": {
        get: {
          summary: "Chart slice drill-down to underlying redacted complaint records",
          responses: { 200: { description: "Filtered drill-down ticket list" }, 400: standardErrors[400] },
        },
      },
      "/api/analytics/nl-query": {
        post: {
          summary:
            "Natural-language analytics converted into a safe, Zod-validated aggregation query plan (never raw LLM DB queries)",
          responses: { 200: { description: "Validated query plan & chart series" }, 400: standardErrors[400] },
        },
      },
      "/api/analytics/reports/preview": {
        post: {
          summary: "Run an ad-hoc Custom Report Builder query preview",
          responses: { 200: { description: "Custom report rows" }, 400: standardErrors[400] },
        },
      },
      "/api/analytics/reports": {
        get: {
          summary: "List shared and user-created saved custom analytics reports",
          responses: { 200: { description: "Saved reports list" } },
        },
        post: {
          summary: "Create & save a custom report with optional weekly/monthly email schedule",
          security: [{ bearerAuth: [] }],
          responses: { 201: { description: "Created saved report" }, 400: standardErrors[400], 403: standardErrors[403] },
        },
      },
      "/api/analytics/reports/{reportId}": {
        patch: {
          summary: "Update a saved custom analytics report or its cron schedule",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated report" }, 403: standardErrors[403], 404: standardErrors[404] },
        },
        delete: {
          summary: "Delete a saved custom analytics report",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Deleted report" }, 403: standardErrors[403], 404: standardErrors[404] },
        },
      },
      "/api/analytics/reports/{reportId}/clone": {
        post: {
          summary: "Clone an existing saved custom report",
          security: [{ bearerAuth: [] }],
          responses: { 201: { description: "Cloned report" }, 403: standardErrors[403], 404: standardErrors[404] },
        },
      },
      "/api/analytics/reports/{reportId}/run-schedule": {
        post: {
          summary: "Trigger immediate PDF/Excel/CSV scheduled email dispatch for a saved report",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Email delivery summary" }, 403: standardErrors[403], 404: standardErrors[404] },
        },
      },
      "/api/analytics/schedules/run-due": {
        post: {
          summary: "Execute all due scheduled analytics reports (HOD/Admin)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Due schedule execution summary" }, 403: standardErrors[403] },
        },
      },
      "/api/analytics/grafana-dashboard": {
        get: {
          summary: "Download importable Grafana dashboard JSON for Campus CMS Prometheus metrics",
          responses: { 200: { description: "Grafana schemaVersion 39 dashboard JSON" } },
        },
      },
      "/metrics": {
        get: {
          summary: "Prometheus exposition format (/metrics) for process, HTTP, SLA, MTTR/MTTA, and complaint volume metrics",
          responses: { 200: { description: "text/plain; version=0.0.4 metrics payload" } },
        },
      },
      "/api/security/webauthn/register/options": {
        post: {
          summary: "Start WebAuthn/Passkey registration ceremony (platform or security key)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "PublicKeyCredentialCreationOptions + signed challengeToken" } },
        },
      },
      "/api/security/webauthn/register/verify": {
        post: {
          summary: "Verify and persist a WebAuthn passkey credential",
          security: [{ bearerAuth: [] }],
          responses: { 201: { description: "Registered credential" }, 400: standardErrors[400] },
        },
      },
      "/api/security/webauthn/credentials": {
        get: {
          summary: "List registered passkeys for the signed-in user",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Credential list" } },
        },
      },
      "/api/security/webauthn/credentials/{credentialId}": {
        delete: {
          summary: "Revoke/remove a registered passkey credential",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Deleted" }, 404: standardErrors[404] },
        },
      },
      "/api/security/webauthn/login/options": {
        post: {
          summary: "Start passwordless WebAuthn passkey login ceremony",
          responses: { 200: { description: "PublicKeyCredentialRequestOptions" } },
        },
      },
      "/api/security/webauthn/login/verify": {
        post: {
          summary: "Verify WebAuthn passkey assertion and issue JWT session (with impossible-travel check)",
          responses: { 200: { description: "Authenticated session" }, 401: standardErrors[401] },
        },
      },
      "/api/security/webauthn/2fa/options": {
        post: {
          summary: "Start WebAuthn passkey 2FA second-factor verification ceremony",
          responses: { 200: { description: "2FA assertion challenge" } },
        },
      },
      "/api/security/webauthn/2fa/verify": {
        post: {
          summary: "Verify WebAuthn passkey 2FA assertion",
          responses: { 200: { description: "Verified 2FA session" }, 401: standardErrors[401] },
        },
      },
      "/api/security/rbac/roles": {
        get: {
          summary: "List fine-grained RBAC role matrix (7 migrated system roles + custom roles)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Role definitions & permission catalog" } },
        },
        post: {
          summary: "Create custom role with granular permissions (Super Admin)",
          security: [{ bearerAuth: [] }],
          responses: { 201: { description: "Created role" }, 403: standardErrors[403] },
        },
      },
      "/api/security/rbac/roles/{roleName}": {
        put: {
          summary: "Update per-permission toggles for a role (Super Admin)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated role" }, 403: standardErrors[403] },
        },
        delete: {
          summary: "Delete a custom role (Super Admin; built-in roles protected)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Deleted role" }, 403: standardErrors[403] },
        },
      },
      "/api/security/audit/verify": {
        get: {
          summary: "Cryptographically verify SHA-256 hash-chain integrity across all audit logs",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Chain integrity report (valid/tampered)" } },
        },
      },
      "/api/security/encryption/status": {
        get: {
          summary: "Inspect AES-256-GCM field-level encryption keyring metadata & encrypted record count",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Encryption keyring status" } },
        },
      },
      "/api/security/encryption/rotate": {
        post: {
          summary: "Rotate AES-256-GCM active key and re-encrypt stored confidential complaint & contact fields",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Rotation summary" }, 403: standardErrors[403] },
        },
      },
      "/api/security/password-breach-check": {
        post: {
          summary: "Check password against known breaches via HIBP SHA-1 k-anonymity (only 5-char prefix transmitted)",
          responses: { 200: { description: "Breach check result" } },
        },
      },
      "/api/security/headers-review": {
        get: {
          summary: "Inspect active security headers, CSP report-only posture, recent violations, and IP allow/deny rules",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Security headers review" } },
        },
      },
      "/api/security/settings": {
        put: {
          summary: "Configure IP allow/deny lists, public-form CAPTCHA/Turnstile, breach blocking, impossible travel, and CSP mode",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated security settings" }, 403: standardErrors[403] },
        },
      },
      "/api/security/csp-report": {
        post: {
          summary: "Collect browser CSP violation reports (Report-Only or Enforced mode)",
          responses: { 202: { description: "Recorded violation" } },
        },
      },
      "/api/privacy/consents": {
        get: {
          summary: "View DPDP/GDPR consent catalog, current user state, and consent ledger",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Consent snapshot" } },
        },
        post: {
          summary: "Grant or withdraw DPDP/GDPR consent for a specific processing purpose",
          security: [{ bearerAuth: [] }],
          responses: { 201: { description: "Recorded consent" } },
        },
      },
      "/api/privacy/export-my-data": {
        get: {
          summary: "Download personal data portability archive (profile, consents, complaints, notifications, passkeys)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "DPDP/GDPR JSON portability export" } },
        },
      },
      "/api/privacy/erasure-requests": {
        get: {
          summary: "List Right to Erasure requests (own for users, all for Admin/DPO)",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Erasure request list" } },
        },
        post: {
          summary: "Submit a Right to Erasure / Anonymization request for Admin/DPO approval",
          security: [{ bearerAuth: [] }],
          responses: { 201: { description: "Created erasure request" } },
        },
      },
      "/api/privacy/erasure-requests/{requestId}/review": {
        post: {
          summary: "Admin/DPO approves (anonymizes PII) or rejects a Right to Erasure request",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Reviewed erasure request" }, 403: standardErrors[403] },
        },
      },
      "/api/privacy/retention": {
        get: {
          summary: "Inspect configured DPDP/GDPR data-retention windows & auto-purge status",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Retention policy" } },
        },
        put: {
          summary: "Update data-retention windows and automatic purge toggle",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Updated retention policy" }, 403: standardErrors[403] },
        },
      },
      "/api/privacy/retention/run": {
        post: {
          summary: "Run dry-run or live data-retention purge job",
          security: [{ bearerAuth: [] }],
          responses: { 200: { description: "Purge summary" }, 403: standardErrors[403] },
        },
      },
      "/api/campus-services/search": {
        get: {
          summary: "Unified cross-module search across Hostel, Mess, Transport, Lost & Found, and (for Statutory Committee) Statutory Cells",
          responses: { 200: { description: "Cross-module search hits" } },
        },
      },
      "/api/campus-services/hostel/rooms": {
        get: { summary: "List hostel block & room registry", responses: { 200: { description: "Hostel rooms" } } },
        post: { summary: "Add hostel room (Warden/Admin)", security: [{ bearerAuth: [] }], responses: { 201: { description: "Created room" } } },
      },
      "/api/campus-services/hostel/rooms/{roomCode}/maintenance": {
        post: { summary: "Create maintenance complaint linked to a hostel room", security: [{ bearerAuth: [] }], responses: { 201: { description: "Linked complaint" } } },
      },
      "/api/campus-services/hostel/room-changes": {
        get: { summary: "List hostel room-change requests", security: [{ bearerAuth: [] }], responses: { 200: { description: "Requests" } } },
        post: { summary: "Submit room-change request", security: [{ bearerAuth: [] }], responses: { 201: { description: "Created request" } } },
      },
      "/api/campus-services/hostel/visitors": {
        get: { summary: "List hostel visitor log", security: [{ bearerAuth: [] }], responses: { 200: { description: "Visitor log" } } },
        post: { summary: "Log visitor check-in (Warden)", security: [{ bearerAuth: [] }], responses: { 201: { description: "Visitor logged" } } },
      },
      "/api/campus-services/hostel/leave-passes": {
        get: { summary: "List night-out / home leave passes", security: [{ bearerAuth: [] }], responses: { 200: { description: "Leave passes" } } },
        post: { summary: "Request night-out/leave pass with automatic parent notification", security: [{ bearerAuth: [] }], responses: { 201: { description: "Pass created & parent notified" } } },
      },
      "/api/campus-services/mess/menu": {
        get: { summary: "View weekly mess/canteen menu", responses: { 200: { description: "Weekly menu" } } },
        post: { summary: "Upsert weekly mess menu item (Warden/Coordinator)", security: [{ bearerAuth: [] }], responses: { 201: { description: "Saved menu" } } },
      },
      "/api/campus-services/mess/ratings": {
        get: { summary: "List meal food-quality ratings", responses: { 200: { description: "Ratings" } } },
        post: { summary: "Rate meal taste, hygiene & portion", security: [{ bearerAuth: [] }], responses: { 201: { description: "Rating saved" } } },
      },
      "/api/campus-services/mess/inspections": {
        get: { summary: "List mess hygiene inspection checklists", responses: { 200: { description: "Inspections" } } },
        post: { summary: "Submit mess hygiene inspection checklist", security: [{ bearerAuth: [] }], responses: { 201: { description: "Inspection logged" } } },
      },
      "/api/campus-services/mess/trends": {
        get: { summary: "Complaint, rating & hygiene trends per mess vendor", responses: { 200: { description: "Vendor trend report" } } },
      },
      "/api/campus-services/transport/routes": {
        get: { summary: "List campus bus routes & live delay status", responses: { 200: { description: "Bus routes" } } },
        post: { summary: "Add bus route (Coordinator/Admin)", security: [{ bearerAuth: [] }], responses: { 201: { description: "Route created" } } },
      },
      "/api/campus-services/transport/routes/{routeCode}/delay": {
        post: { summary: "Report live bus delay with SSE broadcast", security: [{ bearerAuth: [] }], responses: { 201: { description: "Delay recorded" } } },
      },
      "/api/campus-services/transport/routes/{routeCode}/incidents": {
        post: { summary: "Report transport incident linked to route & vehicle", security: [{ bearerAuth: [] }], responses: { 201: { description: "Linked complaint" } } },
      },
      "/api/campus-services/lost-found": {
        get: { summary: "List Lost & Found items (auto-expiring stale open entries)", responses: { 200: { description: "Lost & Found items" } } },
        post: { summary: "Post Lost or Found item with photo & visual tags (returns AI matches)", security: [{ bearerAuth: [] }], responses: { 201: { description: "Item & AI matches" } } },
      },
      "/api/campus-services/lost-found/{id}/matches": {
        get: { summary: "AI visual/semantic matching suggestions for a Lost or Found item", responses: { 200: { description: "Ranked match candidates" } } },
      },
      "/api/campus-services/lost-found/{id}/claim": {
        post: { summary: "Submit ownership proof claim on a Lost & Found item", security: [{ bearerAuth: [] }], responses: { 200: { description: "Claim pending" } } },
      },
      "/api/campus-services/lost-found/{id}/verify-claim": {
        post: { summary: "Verify & approve/reject Lost & Found claim", security: [{ bearerAuth: [] }], responses: { 200: { description: "Updated item" }, 403: standardErrors[403] } },
      },
      "/api/campus-services/statutory/cases": {
        get: { summary: "List confidential Anti-Ragging / ICC / SC-ST cases (strictly committee/complainant scoped)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Decrypted authorized cases" } } },
        post: { summary: "File confidential Anti-Ragging / ICC / SC-ST case with mandatory statutory deadlines", security: [{ bearerAuth: [] }], responses: { 201: { description: "Filed case" } } },
      },
      "/api/campus-services/statutory/cases/{id}": {
        get: { summary: "Inspect confidential statutory case (strict committee/complainant ACL)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Case details" }, 403: standardErrors[403] } },
        patch: { summary: "Update statutory inquiry status, hearing notes & action taken (Statutory Committee)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Updated case" }, 403: standardErrors[403] } },
      },
      "/api/campus-services/statutory/cases/{id}/evidence": {
        post: { summary: "Vault SHA-256 checksummed encrypted evidence into statutory case", security: [{ bearerAuth: [] }], responses: { 201: { description: "Evidence vaulted" }, 403: standardErrors[403] } },
      },
      "/api/campus-services/statutory/compliance-report": {
        get: { summary: "Generate UGC Anti-Ragging, POSH ICC & SC-ST periodic compliance report (PII-free)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Compliance summary" }, 403: standardErrors[403] } },
      },
      "/api/iot/devices": {
        get: { summary: "List registered campus IoT sensors & live telemetry status", responses: { 200: { description: "IoT devices" } } },
        post: { summary: "Register IoT sensor and issue one-time SHA-256 hashed device API key", security: [{ bearerAuth: [] }], responses: { 201: { description: "Registered device & API key" } } },
      },
      "/api/iot/ingest/webhook": {
        post: { summary: "HTTPS IoT sensor ingestion webhook (X-Device-Api-Key) with time-series bucketing & deduplicated auto-ticketing", responses: { 202: { description: "Ingested telemetry & rule evaluation" }, 401: standardErrors[401] } },
      },
      "/api/iot/ingest/mqtt-bridge": {
        post: { summary: "MQTT broker bridge ingestion endpoint (X-Mqtt-Bridge-Secret)", responses: { 202: { description: "Ingested MQTT telemetry" }, 401: standardErrors[401] } },
      },
      "/api/iot/devices/{deviceId}/telemetry": {
        get: { summary: "Fetch time-series telemetry buckets & rollups for a sensor", responses: { 200: { description: "Telemetry buckets" } } },
      },
      "/api/iot/rules": {
        get: { summary: "List IoT threshold & Z-score anomaly alert rules", responses: { 200: { description: "Alert rules" } } },
        post: { summary: "Create IoT threshold or Z-score anomaly auto-ticket rule", security: [{ bearerAuth: [] }], responses: { 201: { description: "Created rule" } } },
      },
      "/api/iot/work-orders": {
        get: { summary: "List preventive-maintenance work orders & checklist templates", responses: { 200: { description: "Work orders" } } },
      },
      "/api/iot/work-orders/generate-due": {
        post: { summary: "Generate due preventive-maintenance work orders from asset service intervals & warranty expiry", security: [{ bearerAuth: [] }], responses: { 201: { description: "Generated work orders" } } },
      },
      "/api/iot/work-orders/{id}/complete": {
        post: { summary: "Complete preventive work order with photo proof, SHA-256 signature, checklist & spare parts", security: [{ bearerAuth: [] }], responses: { 200: { description: "Completed work order" } } },
      },
      "/api/iot/spare-parts": {
        get: { summary: "List spare-parts inventory & low-stock reorder alerts", responses: { 200: { description: "Spare parts & reorder alerts" } } },
        post: { summary: "Add spare part SKU to inventory", security: [{ bearerAuth: [] }], responses: { 201: { description: "Created SKU" } } },
      },
      "/api/iot/spare-parts/{sku}/consume": {
        post: { summary: "Consume spare part on a ticket or work order, tracking cost per ticket & reorder alerts", security: [{ bearerAuth: [] }], responses: { 200: { description: "Consumption & cost summary" } } },
      },
      "/api/iot/floor-plans": {
        get: { summary: "List indoor SVG/GeoJSON building floor plans & clickable rooms", responses: { 200: { description: "Floor plans" } } },
        post: { summary: "Upload sanitized SVG or GeoJSON indoor floor plan with QR room locations", security: [{ bearerAuth: [] }], responses: { 201: { description: "Uploaded floor plan" } } },
      },
      "/api/iot/assets/lifecycle": {
        get: { summary: "Compute asset depreciation, Total Cost of Ownership (TCO) & Replace-vs-Repair recommendations", responses: { 200: { description: "Lifecycle report" } } },
      },
      "/api/integrations/bots/status": {
        get: { summary: "List Telegram, Slack, Microsoft Teams & WhatsApp Cloud API bot configurations and linked users", security: [{ bearerAuth: [] }], responses: { 200: { description: "Chat bot channel status" } } },
      },
      "/api/integrations/bots/{channel}/webhook": {
        post: { summary: "Signed inbound webhook for Telegram, Slack, Teams & WhatsApp bots (reuses RAG/LLM chatbot service)", responses: { 200: { description: "Bot response payload" }, 401: standardErrors[401] } },
      },
      "/api/integrations/bots/simulate": {
        post: { summary: "Simulate a Telegram, Slack, Teams or WhatsApp bot interaction (/file, /status, or AI Q&A)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Simulated bot response" } } },
      },
      "/api/integrations/calendar/status": {
        get: { summary: "Get personal RFC 5545 .ics feed URL and Google Calendar / Outlook OAuth sync status", security: [{ bearerAuth: [] }], responses: { 200: { description: "Calendar sync status" } } },
      },
      "/api/integrations/calendar/ics/{token}": {
        get: { summary: "Per-user RFC 5545 .ics calendar feed with appointments and SLA deadlines", responses: { 200: { description: "text/calendar ICS feed" }, 404: standardErrors[404] } },
      },
      "/api/integrations/calendar/connect": {
        post: { summary: "Connect Google Calendar or Microsoft Outlook OAuth 2.0 (AES-256-GCM encrypted token storage)", security: [{ bearerAuth: [] }], responses: { 201: { description: "Connected calendar" } } },
      },
      "/api/integrations/calendar/sync": {
        post: { summary: "Sync appointments and SLA deadlines to connected Google Calendar / Outlook calendars", security: [{ bearerAuth: [] }], responses: { 200: { description: "Synced calendar events" } } },
      },
      "/api/integrations/erp/connectors": {
        get: { summary: "List Moodle, REST, CSV & SCIM 2.0 ERP/LMS connectors, sync runs & course enrollments", security: [{ bearerAuth: [] }], responses: { 200: { description: "ERP connectors & runs" } } },
        post: { summary: "Create or update a Moodle, generic REST, CSV or SCIM ERP/LMS connector", security: [{ bearerAuth: [] }], responses: { 201: { description: "Saved connector" } } },
      },
      "/api/integrations/erp/connectors/{connectorId}/sync": {
        post: { summary: "Run ERP/LMS user, department & course-enrollment sync with conflict report generation", security: [{ bearerAuth: [] }], responses: { 200: { description: "Sync run & conflicts" } } },
      },
      "/api/integrations/erp/runs/{runId}/conflicts/{conflictId}/resolve": {
        post: { summary: "Resolve an ERP/LMS sync conflict (keep_local, accept_incoming, or merged)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Updated sync run" } } },
      },
      "/api/integrations/scim/v2/Users": {
        get: { summary: "SCIM 2.0 RFC 7644 list campus users (Bearer SCIM token or Admin JWT)", responses: { 200: { description: "SCIM ListResponse" }, 401: standardErrors[401] } },
        post: { summary: "SCIM 2.0 RFC 7644 provision/upsert student or faculty user", responses: { 201: { description: "Provisioned SCIM User" }, 401: standardErrors[401] } },
      },
      "/api/integrations/webhooks": {
        get: { summary: "List outbound HMAC-SHA256 webhooks, event catalogue & delivery logs", security: [{ bearerAuth: [] }], responses: { 200: { description: "Webhooks & logs" } } },
        post: { summary: "Create SSRF-validated outbound webhook with HMAC-SHA256 signing secret & retry policy", security: [{ bearerAuth: [] }], responses: { 201: { description: "Created webhook & one-time signing secret" } } },
      },
      "/api/integrations/webhooks/{webhookId}/test": {
        post: { summary: "Test-fire a signed webhook.test delivery with HMAC-SHA256 headers", security: [{ bearerAuth: [] }], responses: { 200: { description: "Delivery log entry" } } },
      },
      "/api/integrations/developer/usage": {
        get: { summary: "Developer API key usage dashboard, rate-limit counters & recent call logs", security: [{ bearerAuth: [] }], responses: { 200: { description: "Usage metrics & keys" } } },
      },
      "/api/integrations/developer/keys": {
        post: { summary: "Create scoped Developer API key with per-key rate limits (raw key shown once)", security: [{ bearerAuth: [] }], responses: { 201: { description: "Created API key" } } },
      },
      "/api/integrations/developer/sdk-snippets": {
        get: { summary: "Auto-generate JavaScript & Python SDK snippets from live OpenAPI specification", responses: { 200: { description: "Generated JS/Python SDK code" } } },
      },
      "/api/integrations/email/inbound": {
        post: { summary: "Email-to-ticket inbound webhook parsing emails into new complaints or threaded replies", responses: { 201: { description: "Ticket created" }, 200: { description: "Reply threaded or loop suppressed" } } },
      },
      "/api/integrations/email/imap/sync": {
        post: { summary: "Poll/sync IMAP mailbox batch into tickets and threaded replies", security: [{ bearerAuth: [] }], responses: { 200: { description: "IMAP batch sync result" } } },
      },
      "/api/v1/me": {
        get: { summary: "Public Developer API v1: inspect authenticated X-API-Key scopes & rate limit", responses: { 200: { description: "API key identity" }, 401: standardErrors[401] } },
      },
      "/api/v1/complaints": {
        get: { summary: "Public Developer API v1: list non-confidential complaints (scope: complaints:read)", responses: { 200: { description: "Complaints array" }, 401: standardErrors[401], 403: standardErrors[403], 429: { description: "Per-key rate limit exceeded" } } },
        post: { summary: "Public Developer API v1: create a complaint (scope: complaints:write)", responses: { 201: { description: "Created complaint" }, 401: standardErrors[401], 403: standardErrors[403], 429: { description: "Per-key rate limit exceeded" } } },
      },
      "/api/v1/complaints/{complaintId}": {
        get: { summary: "Public Developer API v1: fetch a single complaint by ticket ID (scope: complaints:read)", responses: { 200: { description: "Complaint detail" }, 404: standardErrors[404] } },
      },
      "/api/v1/stats": {
        get: { summary: "Public Developer API v1: fetch campus complaint KPI counts (scope: analytics:read)", responses: { 200: { description: "Aggregate complaint stats" }, 403: standardErrors[403] } },
      },
      "/api/mobile/config": {
        get: { summary: "Fetch mobile/PWA geofence bounds, deep-link schemes, quick actions & push topics", responses: { 200: { description: "Mobile/PWA config" } } },
      },
      "/api/mobile/push/register": {
        post: { summary: "Register Android FCM / iOS APNs push notification token with default department topics", security: [{ bearerAuth: [] }], responses: { 201: { description: "Registered device token" } } },
      },
      "/api/mobile/push/topics": {
        put: { summary: "Update department/category push notification topic subscriptions for a registered device", security: [{ bearerAuth: [] }], responses: { 200: { description: "Updated device subscriptions" } } },
      },
      "/api/mobile/push/broadcast": {
        post: { summary: "Broadcast FCM/APNs topic push notification with deep link to subscribed department devices", security: [{ bearerAuth: [] }], responses: { 200: { description: "Broadcast summary" } } },
      },
      "/api/mobile/geofence/validate": {
        post: { summary: "Validate GPS coordinates against campus geofence perimeter and identify nearest zone", responses: { 200: { description: "Geofence result" } } },
      },
      "/api/mobile/sos/live-location/start": {
        post: { summary: "Start explicit-consent live GPS SOS location sharing session with campus security", security: [{ bearerAuth: [] }], responses: { 201: { description: "Active live SOS session" }, 400: standardErrors[400] } },
      },
      "/api/mobile/sos/live-location/{sessionId}": {
        patch: { summary: "Stream updated GPS coordinates and geofence status to active live SOS session", security: [{ bearerAuth: [] }], responses: { 200: { description: "Updated SOS session" } } },
      },
      "/api/mobile/sos/live-location/{sessionId}/stop": {
        post: { summary: "Stop active live SOS location sharing session", security: [{ bearerAuth: [] }], responses: { 200: { description: "Stopped SOS session" } } },
      },
      "/api/mobile/sos/live-sessions": {
        get: { summary: "List active live SOS location sessions (security/staff see all active; students see own)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Live SOS sessions" } } },
      },
      "/api/scale/cache/stats": {
        get: { summary: "Inspect Redis / LRU cache hit rate, entries & invalidation metrics", security: [{ bearerAuth: [] }], responses: { 200: { description: "Cache metrics" } } },
      },
      "/api/scale/cache/invalidate": {
        post: { summary: "Invalidate Redis/LRU cache by scope (all, config, kb, analytics, tenant)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Invalidation count" } } },
      },
      "/api/scale/complaints/cursor": {
        get: { summary: "Cursor-paginated, tenant-scoped complaints feed with server-side filters (replaces offset pagination)", responses: { 200: { description: "Cursor page with items & nextCursor" } } },
      },
      "/api/scale/search": {
        get: { summary: "Global typo-tolerant full-text search (Atlas Search / MiniSearch fuzzy fallback) across complaints, KB, assets & rooms", responses: { 200: { description: "Ranked fuzzy search results" } } },
      },
      "/api/scale/indexes/explain": {
        get: { summary: "Inspect MongoDB compound & text indexes with live explain(executionStats) IXSCAN plans", security: [{ bearerAuth: [] }], responses: { 200: { description: "MongoDB index & explain plans" } } },
      },
      "/api/scale/storage/status": {
        get: { summary: "Inspect active Object Storage provider (local/S3/MinIO/Azure), objects & lifecycle rules", security: [{ bearerAuth: [] }], responses: { 200: { description: "Object storage status" } } },
      },
      "/api/scale/storage/presign-upload": {
        post: { summary: "Generate pre-signed PUT upload URL (Local HMAC, S3/MinIO SigV4, or Azure SAS)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Pre-signed URL & expiry" } } },
      },
      "/api/scale/storage/upload": {
        post: { summary: "Upload object with ClamAV virus scanning, image thumbnail/compression & pre-signed download URL", security: [{ bearerAuth: [] }], responses: { 201: { description: "Stored object metadata" }, 400: standardErrors[400] } },
      },
      "/api/scale/storage/lifecycle/run": {
        post: { summary: "Run storage lifecycle tier transitions (standard -> infrequent -> archive -> expired)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Lifecycle transition report" } } },
      },
      "/api/scale/tenants/branding": {
        get: { summary: "Resolve per-tenant branding (logo, colors, portal title) & SLA/holiday config by domain or tenantId", responses: { 200: { description: "Tenant branding & SLA" } } },
      },
      "/api/scale/tenants": {
        get: { summary: "List all provisioned tenants (Super Administrator)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Tenants list" }, 403: standardErrors[403] } },
      },
      "/api/scale/tenants/onboard": {
        post: { summary: "Super-Admin tenant onboarding wizard (tenant branding, SLA/holidays, Tenant Admin user, starter KB & lifecycle rule)", security: [{ bearerAuth: [] }], responses: { 201: { description: "Provisioned tenant & admin" }, 403: standardErrors[403] } },
      },
      "/api/scale/tenants/{tenantId}": {
        patch: { summary: "Update per-tenant branding, custom domains, SLA hours, holidays or status (Super Administrator)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Updated tenant" }, 403: standardErrors[403] } },
      },
      "/api/release/flags": {
        get: { summary: "List and evaluate DB-backed feature flags for current user/role/tenant", responses: { 200: { description: "Feature flags & evaluated boolean map" } } },
        post: { summary: "Create or upsert a feature flag with percentage rollout & role/tenant targeting (Admin)", security: [{ bearerAuth: [] }], responses: { 201: { description: "Saved feature flag" } } },
      },
      "/api/release/flags/{key}": {
        put: { summary: "Toggle or update rollout settings for a feature flag (Admin)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Updated feature flag" } } },
        delete: { summary: "Delete a feature flag (Admin)", security: [{ bearerAuth: [] }], responses: { 200: { description: "Deleted flag key" } } },
      },
      "/api/release/whats-new": {
        get: { summary: "Fetch v5.0.0 in-app 'What's New' changelog highlights", responses: { 200: { description: "Release highlights" } } },
      },
      "/api/release/observability/status": {
        get: { summary: "Inspect OpenTelemetry W3C tracing, Sentry DSN & Loki/ELK log-shipping status", security: [{ bearerAuth: [] }], responses: { 200: { description: "Observability status" } } },
      },
    },
  };
}

export function renderSwaggerHtml(specUrl = "/api/docs/openapi.json"): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Campus CMS v4.2 — OpenAPI / Swagger Reference</title>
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
