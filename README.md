# Smart Complaint Management System (CMS) & Campus Governance Platform (v5.0.0)

A comprehensive, cloud-native **AI-Driven Campus Governance, Infrastructure Monitoring, Student Support & Institutional Quality Management Platform** built with **React 19 + Vite 8**, **Node.js + Express 5 + Strict TypeScript (`allowJs: false`) + MongoDB (Mongoose 9)**, **Kubernetes / Helm / Terraform**, **OpenTelemetry / Sentry / Grafana**, **Supply-Chain Security (CodeQL, Trivy, CycloneDX SBOM, Cosign)**, **9-Language (+ RTL Urdu) UX**, **Capacitor Android/iOS Companion**, and a **Standalone Windows `.exe` Installer**.

---

## ✨ Key Capabilities

### 1. Role-Based Access Control (RBAC), 2FA, SSO & Session Security
- **7 Distinct Roles**: `Student`, `Parent / Guardian`, `Faculty`, `Department Coordinator`, `HOD`, `Administrator`, and `Super Administrator` (multi-campus).
- **2FA (RFC 6238 TOTP) & Backup Codes**: Built-in TOTP authenticator setup, verification, and single-use backup codes alongside `crypto.scryptSync` password hashing, rotating refresh tokens, and 5-attempt account lockout.
- **Google & Microsoft Institutional SSO**: Domain-verified institutional SSO sign-in (`POST /api/auth/sso`), plus **Session & Device Management** (`GET /api/auth/sessions`) with device labels and suspicious-login alerts.
- **Personalized Scopes**: Switch between **My Dashboard**, **Department Queue**, and **Campus Overview** with 1-click demo accounts (`Password@123`).

### 2. Provider-Agnostic LLM Layer, RAG Pipeline, Guardrails & Officer Suggest Reply (v4.4.0)
- **Provider-Agnostic LLM Gateway (`backend/services/llm/`)**: Unified adapter interface supporting **OpenAI**, **Anthropic Claude**, **Google Gemini**, **local Ollama**, and built-in **local `nlpEngine`** — selected via `LLM_PROVIDER` with configurable timeouts, exponential backoff retries, structured Pino token/cost logging, and automatic fallback to `nlpEngine` whenever an external provider is unreachable or disabled.
- **RAG Pipeline & Vector Search (`backend/services/rag/`)**: Generates semantic embeddings for Knowledge Base articles, non-confidential resolved complaints (PII-masked), and campus governance policy documents (`POL-SLA-001` – `POL-APPEAL-005`). Supports **MongoDB Atlas Vector Search** (`$vectorSearch` when `VECTOR_SEARCH_MODE=atlas`) with an automatic **local persistent + in-memory hybrid cosine vector index** for offline/self-hosted mode.
- **Upgraded Streaming AI Chatbot (`POST /api/ai/chatbot` + `ChatbotWidget`)**: Answers using retrieved RAG context with clickable **source citation chips** (`[KB-...]`, `[C004]`, `[POL-SLA-001]`), **multi-turn session memory** (`sessionId` + New Chat reset), and **token-by-token SSE streaming** (`stream: true` / `Accept: text/event-stream`).
- **PII Masking & Admin Governance Toggle**: Automatically masks names, emails, phone numbers, and student/staff roll IDs (`[EMAIL_1]`, `[PHONE_1]`, `[ROLL_ID_1]`, `[NAME_1]`) before any text leaves to an external LLM, gated by the Admin Console **"Allow external AI"** toggle (`aiSettings.allowExternalAi`, default `false`).
- **Prompt-Injection Defenses & AI Guardrails**: Multi-rule input filtering (instruction overrides, jailbreaks, system-prompt extraction, delimiter spoofing, base64 smuggling), XML **system-prompt isolation** (`<untrusted_context>` / `<untrusted_user_query>`), and output validation (canary leak blocking, `<script>` stripping, credential/PII redaction).
- **Officer "Suggest Reply" (`POST /api/ai/suggest-reply` + `DetailDialog`)**: RBAC-protected (`Department Coordinator`, `HOD`, `Administrator`, `Super Administrator`) draft generator with tone selector (`Empathetic`, `Formal`, `Concise`) and policy citations — populates an editable textarea before posting.
- **Advanced Smart Triage Engine (`backend/services/triage/` + `TriageHubView`, v4.5.0)**:
  - **Embedding-Based Incident Clusters**: Groups near-duplicate complaints (e.g. a water-pipe burst generating dozens of tickets) into a single **Incident Cluster** (`INC-001`) with a Master Ticket and 1-click **bulk status & resolution propagation** across all member tickets (`POST /api/triage/clusters/run`, `POST /api/triage/clusters/:clusterId/propagate`).
  - **Skill & Workload-Aware Auto-Assignment**: Evaluates officers across **Skills (35%)**, **Department Alignment (20%)**, **Capacity/Workload Headroom (25%)**, **Shift Hours (20%)**, and **Leave Status**, persisting a transparent **"Why Assigned"** factor breakdown on every ticket (`POST /api/triage/assign`).
  - **Logistic-Regression SLA-Breach Prediction & "At Risk" Queue**: Predicts breach probability within the next `N` hours (`GET /api/triage/at-risk`), rendering SLA Risk badges in `ComplaintTable` and a dedicated **At-Risk Queue** for coordinators.
  - **Dynamic 6-Signal Priority Re-Scoring**: Continuously re-scores open tickets combining **sentiment/frustration**, **repeat/cluster count**, **category severity**, **reporter & reopen history**, **safety keywords**, and **ticket age** (`POST /api/triage/rescore`).
  - **No-Code IF-THEN Triage Rules + Historical Simulation**: Admin builder (`POST/PATCH/DELETE /api/triage/rules`) with dry-run **Test Simulation** against historical complaints (`POST /api/triage/rules/simulate`).
  - **Historical Model Evaluation**: Computes precision, recall, F1, accuracy, Brier score, and confusion matrix on historical tickets across the SLA Breach Model, NLP Category Classifier, and Incident Clustering (`GET /api/triage/evaluate`).
- **Production Notification System (`backend/services/notifications/` + `NotificationCenterView`, v4.6.0)**:
  - **BullMQ + Redis Queue with Automatic In-Process Fallback**: Queues all outbound notifications (`notifications-outbound`) with exponential-backoff retries, persistent **Dead-Letter Queue** (`NotificationDeadLetter`), and an Admin **Failed Jobs & Queue** view with 1-click Retry, Retry All, and Discard (`GET /api/notifications/failed-jobs`, `POST /api/notifications/failed-jobs/:dlqId/retry`).
  - **Real Multi-Channel Providers**: **SMTP via Nodemailer** (responsive HTML templates + open-tracking pixel), **SMS via Twilio or MSG91** (`SMS_PROVIDER=twilio|msg91`), **WhatsApp via Meta Cloud API** (Graph API v21.0), and **Web Push with VAPID P-256 ES256 keys** (`GET /api/notifications/push/vapid-public-key`, `POST/DELETE /api/notifications/push/subscribe`).
  - **Per-User Notification Preferences**: Event-by-channel toggle matrix (`In-App`, `Email`, `SMS`, `WhatsApp`, `Web Push`), timezone-aware **Quiet Hours** (with Emergency SOS bypass), language selector (`EN/KN/HI/TA`), and **Digest Mode** (`instant` / `daily` / `weekly`).
  - **Multilingual Template Engine (`EN/KN/HI/TA`)**: Admin-editable templates with HTML-escaped `{{variable}}` placeholders and a **Live Preview** workbench (`GET/POST/PUT/DELETE /api/notifications/templates`, `POST /api/notifications/templates/preview`).
  - **Daily & Weekly Digest Emails**: Tailored **Officer Digests** (pending, at-risk SLA, overdue tickets) and **Student Digests** (recent status updates), with personal preview (`GET /api/notifications/digests/preview`), admin batch runner (`POST /api/notifications/digests/run`), and background scheduler.
  - **End-to-End Delivery Tracking**: Tracks `queued → sent → delivered → opened` / `failed` via provider delivery webhooks (`POST /api/notifications/webhooks/delivery`) and 1×1 GIF open-tracking pixels (`GET /api/notifications/track/open/:deliveryId`), rendered in the **Delivery Logs** UI with KPI cards and Open Rate %.
- **Real-Time Collaboration (`backend/services/collab/` + `useTicketCollaboration` + `LiveTicketThread`, v4.7.0)**:
  - **Socket.IO (JWT Auth + Ticket/Department Rooms) with SSE Fallback**: Authenticated WebSocket server (`socket.io` attached to HTTP server, `ticket:<id>` / `dept:<department>` / `user:<id>` rooms) with automatic client fallback to `/api/events` SSE + REST presence polling.
  - **Live Ticket Thread**: Live viewer presence (`"3 people viewing"`), debounced typing indicators, instant comment delivery, thread/comment read receipts (`Seen by ...`), and comment **Edit / Delete with immutable `edit_history`**.
  - **@Mentions, Internal Notes & Slash Canned Responses**: Staff `@mention` autocomplete (`GET /api/collab/mentionables`), server-enforced **Internal Staff Notes** (strictly redacted from students/non-staff across REST & Socket.IO), and **Canned Responses** library with slash shortcuts (`/closing`, `/ack`, `/need-info`, `/onsite`, `/escalated`, `/resolved-verify`).
  - **Rich Sanitized Markdown, Emoji Reactions & Inline Image Previews**: XSS-safe Markdown renderer (`src/utils/markdown.js`), curated emoji reactions (`👍 ✅ 👀 🙏 🔥 ❤️`), and comment file attachments with inline image thumbnails.
  - **Optimistic UI & Two-Officer Edit Conflict Resolution**: `version` optimistic concurrency control (`expected_version` -> deterministic `HTTP 409 Conflict` with latest `serverState`) plus an inline **Reload Latest / Overwrite** conflict resolution banner in `DetailDialog`.
  - **Collaborative Ticket Watchers**: Follow/unfollow tickets with per-watcher notification rules (`all` / `status_only` / `mentions_only`) and load-testing playbook in [docs/load-testing-realtime.md](docs/load-testing-realtime.md).
- **Feedback, Accountability, Anonymous Reporting & Recognition (`backend/services/feedback/` + `FeedbackImpactView`, v4.8.0)**:
  - **CSAT (1–5) + NPS (0–10) + Configurable Category Surveys & Auto-Reminders**: Per-category survey questions editable by Admins (`GET/PUT /api/feedback/survey-templates`), free-text feedback, and non-spamming automatic survey reminder sweeps (`POST /api/feedback/survey-reminders/run`).
  - **Windowed Reopen Workflow with Auto-Escalation**: Students can reopen resolved tickets within `N` configurable days (`reopenWindowDays`, default `14`) with a reason; automatically escalates **+1 tier** (Coordinator → HOD → Administrator → Super Admin) and tracks officer/department reopen rates.
  - **Truly Anonymous Zero-Login Complaints**: Submits without login via single-use HMAC-SHA256 CAPTCHA + strict per-IP rate limits (`GET /api/feedback/anonymous/captcha`, `POST /api/feedback/anonymous/submit`), returning a one-time SHA-256-hashed tracking token (`ANON-XXXX-XXXX-XXXX`), optional **AES-256-GCM** encrypted contact channel, and two-way anonymous follow-up (`GET/POST /api/feedback/anonymous/{track,reply}/:token`) while keeping reporter identity unrecoverable.
  - **Officer & Department Scorecards + Opt-In Leaderboard**: Computes average resolution time, CSAT, NPS, reopen rate, SLA compliance, and 6-month monthly trends (`GET /api/feedback/scorecards`) with user-controlled opt-in privacy (`PUT /api/feedback/privacy`).
  - **Recognition Badges & Student "Campus Hero" Board**: Awards `Fast Responder`, `Top Rated`, `SLA Champion`, and `Zero Reopen` badges to officers and highlights opt-in students whose reports led to fixes (`GET /api/feedback/recognition`).
  - **Auto-Generated "You Said, We Did" Public Page**: Publicly showcases verified campus fixes from community feedback (`GET /api/feedback/you-said-we-did`) with zero PII exposure.
- **Enterprise Analytics Suite, Forecasting, Custom BI & Prometheus/Grafana Observability (`backend/services/analytics/` + `AnalyticsSuiteView`, v4.9.0)**:
  - **Interactive Recharts Executive Dashboard (`GET /api/analytics/dashboard`)**: Compound-indexed MongoDB `$facet` aggregation pipelines powering **MTTR / MTTA**, **Backlog Ageing** (`0-24h` to `14d+`), clickable **Category × Campus Zone Heatmap**, **Hourly × Day-of-Week Submission Pattern**, **SLA Lifecycle Funnel**, **Escalation Waterfall**, and **Cohort Comparisons** (`Department vs Department` and `Semester vs Semester`).
  - **Time-Series Volume Forecasting & Staffing (`GET /api/analytics/forecast`)**: Prophet-style additive OLS trend + 7-day campus seasonality per category with widening **90% confidence bands** (`yhat`, `yhatLower`, `yhatUpper`), peak day callouts, and officer **Staffing Recommendations** (`Adequate` / `Tight` / `Understaffed`).
  - **No-Code Custom Report Builder (`POST /api/analytics/reports/preview`, `GET/POST/PATCH/DELETE /api/analytics/reports`, `POST /api/analytics/reports/:id/clone`)**: Choose dimensions (`category`, `department`, `campus_zone`, `status`, `priority`, `assigned_to`, `month`), metrics (`count`, `avg_resolution_hours`, `avg_csat`, `sla_compliance_pct`, `overdue_count`, `reopen_count`), filters, and chart types (`bar`, `line`, `area`, `pie`, `table`); save, share, and clone reports.
  - **Scheduled Reports Cron (`POST /api/analytics/reports/:id/run-schedule`, `POST /api/analytics/schedules/run-due`)**: Automated weekly/monthly email dispatch (PDF summary, Excel/Spreadsheet, or formula-safe CSV) to HODs and Administrators via Nodemailer SMTP with background cron sweep.
  - **Chart Drill-Down & Snapshot Exports (`GET /api/analytics/drilldown`)**: Click any chart bar, heatmap cell, or cohort slice to inspect the underlying confidentiality-redacted ticket list and export CSV/JSON snapshots.
  - **Natural-Language Analytics (`POST /api/analytics/nl-query`)**: Compiles plain-English prompts (e.g., `"Show hostel complaints last month by status"`) into a strictly allowlisted, Zod-validated **Query Plan AST** — never executing raw LLM database queries and actively blocking NoSQL/JS injection (`$where`, `eval`, `db.`).
  - **Prometheus `/metrics` & Importable Grafana Dashboard (`GET /metrics`, `GET /api/analytics/grafana-dashboard`)**: Standard Prometheus `text/plain; version=0.0.4` metrics (`cms_complaints_total`, `cms_sla_compliance_percent`, `cms_mttr_hours`, `cms_mtta_hours`, `cms_csat_avg`, `cms_http_requests_total`, memory & SSE gauges) paired with an importable 11-panel Grafana schema v39 dashboard in [monitoring/grafana/campus-cms-analytics-dashboard.json](monitoring/grafana/campus-cms-analytics-dashboard.json).
- **Enterprise Security, WebAuthn Passkeys, Fine-Grained RBAC, Hash-Chain Audit, Field Encryption & DPDP/GDPR Compliance (`backend/services/security/` + `SecurityPrivacyHubView`, v4.10.0)**:
  - **WebAuthn / Passkeys (`POST /api/security/webauthn/{register,login,2fa}/*`, `GET/DELETE /api/security/webauthn/credentials`)**: Standards-compliant W3C WebAuthn ceremonies (ES256 P-256 & RS256, RP ID hash, UP flag, `signCount` replay protection, single-use signed challenges) supporting **platform passkeys** (Touch ID / Windows Hello) and **hardware security keys** (YubiKey / FIDO2) for both **passwordless login** and **2FA**, plus credential management UI.
  - **Fine-Grained Permission Matrix (`GET/POST/PUT/DELETE /api/security/rbac/roles`, `GET /api/security/rbac/my-permissions`)**: 24 granular permissions (`complaint.reassign`, `report.export`, `budget.sign`, `audit.verify`, `privacy.approve_erasure`, `security.manage_rbac`, `security.rotate_keys`, etc.) with all 7 built-in roles seamlessly migrated into `RoleDefinition` (zero breaking behavior) plus Super Admin custom roles & per-permission toggles (`npm run migrate:rbac-audit`).
  - **Tamper-Evident Audit Hash Chain (`GET /api/security/audit/verify`, `POST /api/security/audit/backfill`)**: Every `AuditLog` entry stores sequential `seq`, `prevHash`, and SHA-256 `entryHash` chained to the previous entry; real-time cryptographic integrity verification detects any post-hoc DB modification or deletion.
  - **AES-256-GCM Field-Level Encryption & Key Rotation (`GET /api/security/encryption/status`, `POST /api/security/encryption/rotate`)**: Encrypts confidential complaint descriptions and reporter contact details at rest (`enc:v1:<keyId>:<iv>:<tag>:<cipher>`), transparently decrypts for authorized viewers, and supports zero-downtime key rotation via API or CLI (`npm run rotate:encryption-keys`).
  - **Privacy Compliance (India DPDP Act 2023 / GDPR)**: Purpose-scoped `ConsentRecord` ledger (`GET/POST /api/privacy/consents`), **Download My Data** JSON portability archive (`GET /api/privacy/export-my-data`), **Right to Erasure / Anonymization** workflow with Admin/DPO approval (`POST /api/privacy/erasure-requests`, `POST /api/privacy/erasure-requests/:id/review`), and configurable data-retention policies with dry-run & automatic purge cron (`GET/PUT /api/privacy/retention`, `POST /api/privacy/retention/run`).
  - **Security Extras**: Public-form **CAPTCHA / Cloudflare Turnstile** enforcement (`GET/POST /api/security/captcha`), **IP Allow / Deny Lists** with IPv4 CIDR matching (`ipAccessControlMiddleware`), **Geo / Impossible-Travel Login Alerts** (Haversine velocity `km/h` check), **HIBP k-Anonymity Password Breach Check** (`POST /api/security/password-breach-check` transmitting only the 5-char SHA-1 prefix), and **Security Headers / CSP Review with Report-Only Mode** (`GET /api/security/headers-review`, `POST /api/security/csp-report`).
  - **Threat Model & Compliance Docs**: Full STRIDE threat model in [docs/security/THREAT_MODEL_STRIDE.md](docs/security/THREAT_MODEL_STRIDE.md) and OWASP ASVS 4.0.3 (Level 2) mapping in [docs/security/OWASP_ASVS_CHECKLIST.md](docs/security/OWASP_ASVS_CHECKLIST.md).
- **Unified Campus Services Suite (`backend/services/campusServices/` + `CampusServicesHubView`, v4.11.0)**:
  - **Unified Navigation & Cross-Module Search (`GET /api/campus-services/search`)**: Single **Campus Services** workspace entry with instant search across Hostel Rooms, Mess Menus/Vendors, Bus Routes, Lost & Found items, and (strictly scoped to `Statutory Committee` / `Super Administrator`) Statutory Cases.
  - **Hostel Module (`Warden` Role — `warden@campus.edu`)**: Room/block registry (`HostelRoom`), room-linked maintenance complaints (`POST /hostel/rooms/:roomCode/maintenance`), room-change requests with Warden approval & occupancy transfer, visitor check-in/check-out log, and Night-Out/Home/Medical leave passes with automatic parent notifications (`NotificationLog`).
  - **Mess / Canteen Module**: Weekly menu management (`MessMenuItem`), per-meal student quality ratings (`taste`, `hygiene`, `portion` 1–5), hygiene inspection checklists with `Pass`/`Conditional`/`Fail` scoring, and complaint & quality trends per mess vendor (`GET /mess/trends`).
  - **Transport Module**: Campus shuttle bus routes (`BusRoute`), live student delay reporting with SSE broadcast (`transport:delay`), and incident reporting linked directly to route & vehicle (`POST /transport/routes/:routeCode/incidents`).
  - **Lost & Found Board with AI Visual Matching**: Photo uploads, visual/color tag extraction, AI matching suggestions between Lost & Found entries (`GET /lost-found/:id/matches`), ownership claim verification (`POST /lost-found/:id/verify-claim`), and automatic expiry of stale open items.
  - **Anti-Ragging / ICC (POSH) / SC-ST Statutory Cells (`Statutory Committee` Role — `committee@campus.edu`)**: Strictly isolated confidential case management (`StatutoryCase` encrypted with AES-256-GCM; denied `403` to Wardens, HODs, and regular Admins), mandatory UGC/POSH/SC-ST timelines (`24h/7d/15d`, `7d/60d/90d`, `3d/15d/30d`), SHA-256 checksummed encrypted **Evidence Vault**, and PII-free periodic compliance reports (`GET /statutory/compliance-report`).
- **IoT Telemetry, Anomaly Auto-Ticketing, Preventive Maintenance, Spare Parts, Indoor Floor Plans & Asset Lifecycle (`backend/services/iot/` + `IotFacilityHubView` + upgraded `CampusMapView`, v4.12.0)**:
  - **IoT Ingestion API (`POST /api/iot/ingest/webhook` & `POST /api/iot/ingest/mqtt-bridge`)**: Supports HTTPS webhooks authenticated via SHA-256-hashed per-device API keys (`X-Device-Api-Key`) and MQTT broker bridges (`X-Mqtt-Bridge-Secret`, topic `campus/sensors/<deviceId>/<type>`) for `water_level`, `water_leak`, `power`, `temperature`, `air_quality`, `wifi_ap`, and `cctv_door` sensors — stored efficiently using the **MongoDB Time-Series Bucket Pattern** (`SensorTelemetryBucket` daily rollups + samples). Includes a fake sensor simulator CLI (`npm --prefix complaint-management-frontend/backend run simulate:sensors`).
  - **Threshold & Z-Score Anomaly Auto-Ticketing (`GET/POST/PATCH/DELETE /api/iot/rules`)**: Evaluates numeric thresholds and statistical Z-score spikes against historical telemetry buckets, automatically creating linked asset complaints (`CampusAsset.status = "Needs Service"`) while **deduplicating** against existing open tickets.
  - **Preventive Maintenance Scheduler (`POST /api/iot/work-orders/generate-due`, `POST /api/iot/work-orders/:id/complete`)**: Automatically generates recurring work orders from asset service intervals and 30-day warranty expiry horizons with category checklist templates, technician assignment, spare-part consumption, and completion proof (**photo URL + SHA-256 digital signature**).
  - **Spare-Parts Inventory (`GET/POST /api/iot/spare-parts`, `POST /api/iot/spare-parts/:sku/{consume,restock}`)**: Tracks SKU stock levels, automatic low-stock reorder alerts (`NotificationLog`), and **cost per ticket** rolled onto linked complaints and assets.
  - **Upgraded `CampusMapView` (`GET/POST /api/iot/floor-plans`)**: Supports sanitized **SVG / GeoJSON** indoor floor-plan uploads, clickable rooms, complaint marker clustering, live IoT sensor status overlays, and 1-click **QR-Scan "Report Here"** room-level complaint pre-fill.
  - **Asset Lifecycle & Replace-vs-Repair (`GET /api/iot/assets/lifecycle`)**: Computes straight-line/declining-balance **depreciation**, current book value, cumulative repair spend, **Total Cost of Ownership (TCO)**, and automated **`Replace Immediately` / `Plan Replacement` / `Repair & Maintain`** guidance.
- **Enterprise Integrations, Chat-Channel Bots, Calendar Sync, ERP/LMS/SCIM, Outbound Webhooks, Public Developer API & Email-to-Ticket (`backend/services/integrations/` + `IntegrationsHubView`, v4.13.0)**:
  - **Chat-Channel Bots (`POST /api/integrations/bots/{telegram,slack,teams,whatsapp}/webhook`, `POST /api/integrations/bots/simulate`)**: Multi-channel Telegram, Slack, Microsoft Teams & WhatsApp Cloud API bots with cryptographic signature & replay-window verification (`X-Slack-Signature`, `X-Telegram-Bot-Api-Secret-Token`, `X-Hub-Signature-256`, Teams HMAC) supporting `/file`, `/status CMP-...`, status update pushes, and natural-language Q&A reusing the RAG/LLM chatbot pipeline.
  - **Calendar Sync & Personal `.ics` Feeds (`GET /api/integrations/calendar/ics/:token`, `POST /api/integrations/calendar/{connect,sync}`)**: Per-user revocable RFC 5545 `.ics` feeds for appointments and SLA deadlines plus Google Calendar / Microsoft Outlook OAuth 2.0 sync with AES-256-GCM encrypted token storage.
  - **Real ERP / LMS & SCIM 2.0 Connectors (`GET/POST /api/integrations/erp/connectors`, `POST /api/integrations/erp/connectors/:id/sync`, `GET/POST /api/integrations/scim/v2/Users`)**: Moodle REST, generic REST, CSV batch import, and RFC 7644 SCIM 2.0 directory provisioning syncing students, faculty, departments & course enrollments (`CourseEnrollment`), scheduled sync sweeps, and a **Conflict Report** (`ROLL_ID_EMAIL_COLLISION`, `DEPARTMENT_MISMATCH`, `ROLE_ESCALATION_BLOCKED`) with admin resolution.
  - **HMAC-SHA256 Outbound Webhooks (`GET/POST/PATCH/DELETE /api/integrations/webhooks`, `POST /api/integrations/webhooks/:id/test`)**: SSRF-validated subscriptions, 10-event campus catalogue, `X-CMS-Signature-256` HMAC signing, configurable retry policy & dead-letter logs, and a 1-click **Test Fire** verifier.
  - **Public Developer API & Auto-Generated SDKs (`/api/v1/{me,complaints,stats}`, `GET/POST/DELETE /api/integrations/developer/{usage,keys}`, `GET /api/integrations/developer/sdk-snippets`)**: SHA-256 hashed scoped API keys (`complaints:read`, `complaints:write`, `analytics:read`, `calendar:read`, `webhooks:manage`, `erp:sync`), per-key sliding-window rate limits (`X-RateLimit-*` + `429`), usage dashboard, and live **JavaScript (`fetch`) & Python (`requests`) SDK snippets** generated directly from the OpenAPI 3.0.3 spec.
  - **Email-to-Ticket (`POST /api/integrations/email/inbound`, `POST /api/integrations/email/imap/sync`)**: Parses inbound email webhooks and IMAP mailbox batches into complaints, threads replies onto existing tickets via `[CMP-...]` or `In-Reply-To`/`References` headers, strips quoted reply trails, and suppresses auto-reply/bounce loops. See [docs/integrations-security.md](docs/integrations-security.md).
- **Native Mobile Companion (`mobile-app/` Capacitor 6) & Offline-First PWA (`backend/services/mobile/` + `MobilePwaHubView` + `offlineDb.js` + `nativeBridge.js`, v4.14.0)**:
  - **Native Push Notifications (FCM Android & APNs iOS) & Department Topics (`POST /api/mobile/push/register`, `PUT /api/mobile/push/topics`, `POST /api/mobile/push/broadcast`)**: Capacitor `@capacitor/push-notifications` device token registration, department/category topic subscriptions, and staff topic broadcast with deep links.
  - **Biometric Unlock (Face ID / Fingerprint), Keychain/Keystore Storage & Auto-Lock**: Native secure vault (`SecureStoragePlugin` / `Preferences` + Web fallback), Face ID / Fingerprint / WebAuthn platform verification, and configurable inactivity auto-lock screen.
  - **Camera/Gallery Capture with On-Device Compression, GPS Campus Geofence & Facility QR Scanner (`POST /api/mobile/geofence/validate`)**: HTML5 canvas JPEG downscaling on device, Haversine campus geofence validation (`CAMPUS_GEOFENCE_LAT`/`LNG`/`RADIUS_M`), and facility QR payload decoding pre-filling room-level location.
  - **Offline-First Architecture (Dexie IndexedDB + Background Sync + Conflict Resolution + Exponential Backoff)**: Replaces `localStorage` drafts with `CampusCmsOfflineDB` (**Dexie** IndexedDB), Service Worker `sync` event (`cms-offline-sync`), live sync status indicator, exponential backoff retry, and configurable **Last-Write-Wins** or **Manual Merge UI** for HTTP 409 conflicts.
  - **Deep Links / Universal Links, Share-Sheet & Home-Screen Quick Actions**: Android App Links (`GET /.well-known/assetlinks.json`), iOS Universal Links (`GET /.well-known/apple-app-site-association`), `campus-cms://ticket/:id` routing, PWA `share_target` (**"Report to CMS"**), and Home-Screen `shortcuts` (**Emergency SOS**, **New Complaint**).
  - **One-Tap SOS Widget + Shake-to-SOS + Explicit-Consent Live GPS Sharing (`POST /api/mobile/sos/live-location/start`, `PATCH /api/mobile/sos/live-location/:sessionId`, `POST .../stop`, `GET /api/mobile/sos/live-sessions`)**: `devicemotion` shake detector with false-trigger cooldown, mandatory explicit consent guard, live GPS breadcrumb streaming with SSE `sos:location` alerts to Campus Security, and 1-tap Stop Sharing.
  - **Signed Mobile Release Pipeline & Store Checklist**: Fastlane (`mobile-app/fastlane/Fastfile` & `Appfile`), GitHub Actions signed Android `.aab` & iOS `.ipa` workflow (`.github/workflows/mobile-release.yml`), and full Google Play & Apple App Store checklist in [docs/mobile-release-guide.md](docs/mobile-release-guide.md).
- **Enterprise Scaling, Performance & True Multi-Tenant Isolation (`backend/services/scale/` + `ScaleMultiTenantHubView` + `VirtualizedList`, v4.15.0)**:
  - **Distributed Redis Caching & Rate Limiting (`GET /api/scale/cache/stats`, `POST /api/scale/cache/invalidate`)**: `ioredis` caching (config, tenant branding, KB, analytics & explain plans) with scoped invalidation rules and atomic Redis distributed rate limiting (`X-RateLimit-Backend: redis|memory`) with automatic in-memory LRU fallback.
  - **Cursor Pagination, Compound MongoDB Indexes (`explain()`) & Typo-Tolerant Global Search (`GET /api/scale/complaints/cursor`, `GET /api/scale/search`, `GET /api/scale/indexes/explain`)**: Opaque base64url cursor pagination (`{ createdAt, _id }`), tenant-first compound & full-text MongoDB indexes (`npm --prefix complaint-management-frontend/backend run db:indexes`), live `explain("executionStats")` `IXSCAN` plan inspection, and global typo-tolerant search (Atlas Search `$search` / MiniSearch Damerau-Levenshtein `maxEdits <= 2` fallback).
  - **Multi-Cloud Object Storage, Pre-Signed URLs, Thumbnails, ClamAV & Lifecycle (`POST /api/scale/storage/{presign-upload,upload,lifecycle/run}`)**: Storage provider abstraction (`local`, `s3`, `minio`, `azure`) with HMAC / AWS SigV4 / Azure SAS pre-signed URLs, `sharp` WebP thumbnail/compression pipeline, ClamAV TCP INSTREAM + EICAR/executable malware scanning, and automated Standard → Infrequent → Archive → Expire lifecycle tiering.
  - **Frontend Performance (`React.lazy` Code Splitting, `VirtualizedList`, Image Lazy Loading, Bundle Analysis & Lighthouse CI)**: Route/tab-based `React.lazy` + `<Suspense>`, Vite Rollup `manualChunks` + `npm --prefix complaint-management-frontend run analyze:bundle`, O(viewport) `VirtualizedList` for 2,000+ rows, `loading="lazy" decoding="async"` across images, and `lighthouserc.json` enforcing **≥ 90%** Performance / Accessibility / Best-Practices / PWA budgets.
  - **True Multi-Tenant Mode & Super-Admin Onboarding Wizard (`GET/POST/PATCH /api/scale/tenants`, `GET /api/scale/tenants/branding`)**: `tenantId` isolation across users, complaints, KB, assets, configs & storage; per-tenant branding (logo, primary/accent colors, custom domains), per-tenant SLA/holidays, JWT-enforced anti-spoofing isolation verified by automated cross-tenant security tests.
  - **k6 Load Tests & Capacity Planning**: Production k6 load test suite in [load-tests/k6-campus-cms.js](load-tests/k6-campus-cms.js) (`p95 < 250ms`, `p99 < 600ms`, `< 1%` errors) and capacity sizing + before/after benchmarks template in [docs/capacity-planning-and-benchmarks.md](docs/capacity-planning-and-benchmarks.md).
- **Cloud-Native Launch, SRE Observability, Supply-Chain Security, Feature Flags & 9-Language (+ RTL Urdu) UX (`v5.0.0`)**:
  - **Kubernetes, Helm, Terraform & Progressive Rollouts**: Production K8s manifests (`infra/k8s/manifests.yaml` — HPA 2–12, probes, TLS Ingress, daily cloud backup & monthly restore-drill CronJobs), Helm chart (`infra/helm/campus-cms/` with `values-staging.yaml` & `values-production.yaml`), Terraform AWS KMS/S3 sample (`infra/terraform/`), and Staging/Production Canary (`10% -> 50% -> 100%`) + Blue-Green deployment workflow (`.github/workflows/deploy-release.yml`).
  - **Full-Stack SRE Observability**: W3C OpenTelemetry distributed tracing (`traceparent` + `X-Trace-Id` in `backend/utils/observability.ts`), Sentry error reporting (backend & `src/services/sentryClient.js`), Loki/Promtail (`monitoring/loki/promtail-config.yaml`) & ELK/Filebeat (`monitoring/elk/filebeat.yml`) log shipping, Prometheus alert rules (`monitoring/prometheus/alert-rules.yml`), and Grafana SRE Dashboard (`monitoring/grafana/campus-cms-sre-observability-dashboard.json`).
  - **Supply-Chain Security**: `.github/dependabot.yml` across all ecosystems plus `.github/workflows/supply-chain-security.yml` running **CodeQL SAST**, **Trivy** container vulnerability scans, **CycloneDX SBOM** generation, and keyless **Cosign** Docker image signing.
  - **Self-Hosted Feature Flags & In-App "What's New"**: MongoDB-backed `FeatureFlag` rollout engine (deterministic SHA-256 percentage rollouts, role/tenant targeting) at `/api/release/flags`, `/api/release/whats-new`, and `/api/release/observability/status`, paired with an interactive in-app `WhatsNewModal` with Admin live toggles.
  - **UX Polish & 9-Language Localization (+ RTL Urdu)**: Command Palette (`Ctrl+K`), Keyboard Shortcuts cheat-sheet (`?`), Role-Based Guided Onboarding Tour (`G`), Empty-State SVG Illustrations, Skeleton Loaders, Dark-Mode contrast polish, and **9 full locales** (`en`, `kn`, `hi`, `ta`, `te`, `ml`, `mr`, `bn`, and **RTL Urdu `ur`** with automatic `document.documentElement.dir = "rtl"`) verified at 100% coverage via `npm --prefix complaint-management-frontend run i18n:report`.
  - **VitePress Docs Site, OSS Governance & Release Playbooks**: Complete documentation site in `docs-site/` (role guides, admin/SRE guide, API reference, Mermaid architecture diagrams, runbooks, FAQ), `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, GitHub Issue/PR templates, `CHANGELOG.md`, 5-minute demo script ([docs/v5-demo-script-and-screenshots.md](docs/v5-demo-script-and-screenshots.md)), and Day 1–15 regression checklist ([docs/v5-final-regression-checklist.md](docs/v5-final-regression-checklist.md)).
- **Voice, Sentiment & Visual Defect Inspection**: Real-time emotion/frustration scoring, browser voice-to-text dictation & voice navigation, image/video defect scans stamped with **SHA-256 checksums**, duplicate **Me Too (+1)** deflection, AI executive summaries, and predictive hotspots.

### 3. Emergency SOS, Confidential Workflows, Parent Portal & Campus Governance
- **Emergency SOS Dispatch (`POST /api/sos`)**: Immediate high-priority escalation (1h SLA) for medical, harassment/ragging, fire, or security incidents with live SSE broadcast alerts.
- **Confidential Grievance Privacy Controls**: Server-enforced visibility filtering so restricted complaints are only accessible to the reporter, assigned officer, HOD, and Administrators.
- **Parent / Guardian Consent Portal**: Students generate/revoke consent access codes (`PAR-XXXX`) for verified parent tracking.
- **Governance & Campus Ops Hub (`GovernanceHubView`)**:
  - **Public Campus Issue Bulletin Board** (non-sensitive infrastructure status) & **Printable Facility QR Codes** (`?location=...&category=...&zone=...` auto-fill).
  - **Campus Polls & Student Suggestion Portal** with live voting & idea upvotes.
  - **Appointment Scheduling & Meeting Minutes** with coordinators, HODs, or counsellors + action-item tracking.
  - **Asset & Infrastructure Maintenance Registry** (warranty dates, service intervals) & **Department Maintenance Budgets** with **Digital E-Signature** sign-off.
  - **Department Subtasks** & progress tracking inside ticket details.

### 4. Working-Day SLA Escalation, Compliance (NAAC / NBA / IQAC), i18n & Accessibility
- **Working-Day & Holiday SLA Engine**: Configurable working days, campus holiday exclusions, and multi-tier automatic escalation (`Coordinator → HOD → Administrator`).
- **9-Language Interface (+ RTL Urdu) & Thread Translation**: Full UI localization & phrase translation across **English (`en`), ಕನ್ನಡ (`kn`), हिन्दी (`hi`), தமிழ் (`ta`), తెలుగు (`te`), മലയാളം (`ml`), मराठी (`mr`), বাংলা (`bn`), and اردو (`ur`, automatic `dir="rtl"`)** with 100% coverage verification (`npm --prefix complaint-management-frontend run i18n:report`).
- **Accessibility Toolbar**: Adjustable font size (`A- / A / A+`), High Contrast mode, keyboard navigation, ARIA tabs/live regions, and voice commands.
- **NAAC / NBA / IQAC Audit Compliance & Exports**: Export institutional compliance PDFs plus filtered **PDF**, **Excel (`.xlsx`)**, **CSV** (formula-safe), and **JSON** reports.
- **Offline Complaint Drafting & Auto-Sync PWA**: Queue drafts offline in `localStorage` (`Sync Offline` queue) with Service Worker caching & push alerts.

### 5. Production Hardening, Observability & Full TypeScript Backend (v4.1.0 → v4.2.0)
- **100% Strict TypeScript Backend (`allowJs: false`)**: Every backend module — utilities, Express middleware (with global `Express.Request` augmentation for `req.id`, `req.log`, `req.user`), Zod schemas & inferred DTOs, typed Mongoose 9 models & `HydratedDocument` interfaces, services, all 6 route modules, seed scripts, `server.ts`, and `tests/*.test.ts` — is strict TypeScript compiled via `tsc` into `backend/dist/` (and typechecked end-to-end via `tsconfig.typecheck.json`).
- **Complete Zod Request-Schema Validation (`backend/schemas/*.ts` + `backend/middleware/validate.ts`)**: Express 5–safe validation across **all 6 route modules** (`authRoutes`, `complaintRoutes`, `aiAndUploadRoutes`, `kbAndNotificationRoutes`, `adminRoutes`, and `governanceRoutes`) with SSRF URL refinements and typed `z.infer` DTOs.
- **Centralized Error Handling & Typed Error Classes (`backend/utils/errors.ts` + `backend/middleware/errorHandler.ts`)**: Strongly typed `ErrorCode` union, `ErrorDetail`, and `ValidationError`, `AuthError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `AccountLockedError`, `RateLimitError`, and `ServiceUnavailableError` normalized into a consistent response contract:
  ```json
  {
    "success": false,
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "field": "body.email", "message": "Please provide a valid email address", "code": "invalid_string" }]
  }
  ```
- **Structured JSON Logging (`pino`) & Request-ID Correlation**: Every request propagates or generates an `X-Request-Id` header, attaches a child `req.log` logger, tracks latency/status, and automatically redacts passwords, JWTs, cookies, OTP codes, and 2FA secrets.
- **Docker/K8s Health Probes & Graceful Shutdown**:
  - `GET /api/health/live` — Liveness probe (Node event loop & memory health).
  - `GET /api/health/ready` — Readiness probe (MongoDB connected and not shutting down).
  - `SIGTERM` / `SIGINT` handler flips readiness to `503`, stops the SLA scheduler, sends `event: shutdown` and closes all SSE streams, drains in-flight HTTP requests, and closes MongoDB cleanly.
- **Code Quality & Git Hooks**: Root **Oxlint** (`.oxlintrc.json`), **Prettier** (`.prettierrc.json`), **Husky** (`pre-commit`: lint + typecheck + unit tests), and **Commitlint** (Conventional Commits).
- **TypeScript Migration Complete (Phases 1–6)**:
  - Phase 1: `tsconfig.json`, `utils/security.ts`, `utils/nlpEngine.ts`
  - Phase 2: `utils/errors.ts`, `utils/logger.ts`, `utils/aiAdvancedEngine.ts`, `utils/notifications.ts`, `utils/openapi.ts`
  - Phase 3: `middleware/requestLogger.ts` (`Express.Request` augmentation), `middleware/validate.ts`, `middleware/errorHandler.ts`, and `schemas/*.ts` (including `governanceSchemas.ts`)
  - Phase 4: `models/index.ts` (typed Mongoose 9 schemas & `HydratedDocument` interfaces), `config/db.ts`, `services/*.ts`
  - Phase 5: All 6 route modules (`routes/*.ts`), `seedData.ts`, `seed.ts`, `server.ts`
  - Phase 6: Locked `"allowJs": false`, added `tsconfig.typecheck.json`, and migrated all backend test suites to `tests/*.test.ts` (zero `.js` files & zero explicit `any` types remaining in `backend/`).

### 6. DevOps, OpenAPI Docs, Monitoring, DR Snapshot & Mobile Companion
- **Real-Time Ops Telemetry & SHA-256 Disaster Recovery**: Live uptime, request latency, memory RSS, error tracking (`GET /api/ops/metrics`), and integrity-verified backup/restore (`GET /api/ops/backup`).
- **Swagger / OpenAPI 3.0.3 Reference**: Interactive API explorer at `GET /api/docs` and spec at `GET /api/docs/openapi.json` (including `ErrorResponse`, `X-Request-Id`, and liveness/readiness probes).
- **Docker, GitHub Actions CI/CD & Mobile Companion**: Production 3-stage `Dockerfile`, `docker-compose.yml`, `.github/workflows/ci-cd.yml`, and Capacitor **Android & iOS** wrapper in `mobile-app/`.

---

## 📁 Project Architecture

```text
complaint-management-system/
├── .github/
│   ├── dependabot.yml                    # Automated dependency updates across npm, Docker & Actions
│   ├── ISSUE_TEMPLATE/                   # Bug report & feature request YAML templates
│   ├── PULL_REQUEST_TEMPLATE.md          # Standardized PR quality & security checklist
│   └── workflows/
│       ├── ci-cd.yml                     # CI/CD: lint, TS build, 80% coverage gates, Playwright E2E + axe-core, Docker verify & artifacts
│       ├── deploy-release.yml            # Staging Helm deploy, Production Canary/Blue-Green & monthly backup/restore drill
│       ├── supply-chain-security.yml     # CodeQL SAST, Trivy container scan, CycloneDX SBOM & Cosign image signing
│       └── mobile-release.yml            # Fastlane signed Android AAB & iOS IPA builds
├── infra/
│   ├── k8s/manifests.yaml                # K8s Deployment, HPA (2-12), probes, TLS Ingress, backup & restore-drill CronJobs
│   ├── helm/campus-cms/                  # Production Helm chart (values-staging.yaml, values-production.yaml, Canary/Blue-Green)
│   └── terraform/                        # AWS KMS + encrypted S3 media/backups Terraform sample
├── monitoring/
│   ├── prometheus/alert-rules.yml        # SRE alert rules (5xx error rate, p95 latency, SLA sweep failures, queue depth)
│   ├── grafana/                          # Importable Analytics & SRE Observability Grafana dashboards
│   ├── loki/promtail-config.yaml         # Loki/Promtail JSON log shipping
│   └── elk/filebeat.yml                  # ELK/Filebeat JSON log shipping
├── docs-site/                            # VitePress docs site (role guides, admin/SRE, API, Mermaid architecture, runbooks, FAQ)
├── docs/                                 # STRIDE threat model, ASVS, capacity planning, demo script & Day 1-15 regression checklist
├── load-tests/k6-campus-cms.js           # k6 load testing suite
├── CHANGELOG.md                          # Complete v4.0.0 -> v5.0.0 changelog
├── CONTRIBUTING.md / SECURITY.md / CODE_OF_CONDUCT.md
├── .husky/
│   ├── pre-commit                        # Runs lint, backend typecheck & unit tests
│   └── commit-msg                        # Enforces Conventional Commits via commitlint
├── .oxlintrc.json                        # Root Oxlint rules (no-console, TS/Node/Unicorn)
├── .prettierrc.json                      # Shared Prettier formatting rules
├── commitlint.config.cjs                 # Commitlint Conventional Commits config
├── playwright.config.ts                  # Playwright E2E runner (compiled backend + Vite dist + /api/health/ready + traces)
├── e2e/
│   ├── helpers/resetDb.ts                # Deterministic DB wipe & re-seed hook (seed:reset)
│   ├── golden-paths.spec.ts              # 6 E2E golden paths (lifecycle, SOS, parent portal, offline sync, i18n, a11y)
│   └── accessibility.spec.ts             # Automated @axe-core/playwright WCAG 2.0/2.1 A/AA audits
├── Dockerfile                            # 3-stage build (Vite UI + Backend TS + Alpine runtime)
├── docker-compose.yml                    # MongoDB 8 + Campus CMS with readiness healthchecks
├── package.json                          # Root workspace scripts (dev, test, test:e2e, seed:reset, lint, format, build)
├── start-local.ps1                       # One-command localhost launcher (API :5000 + UI :5173)
├── README.md
├── mobile-app/                           # Capacitor Android & iOS companion wrapper
├── installer/                            # Standalone Windows .exe installer package
│   ├── Campus-CMS-Setup.exe              # Self-contained GUI Setup Wizard (~34.9 MB)
│   ├── Campus-CMS.exe                    # Standalone Desktop Launcher & Control Center
│   ├── README.md                         # Standalone installer & silent deploy guide
│   └── src/                              # C# WinForms sources & reproducible build script
└── complaint-management-frontend/
    ├── .env.example
    ├── .vscode/launch.json               # VS Code debug configs (API, tests, Vite Chrome)
    ├── index.html
    ├── package.json
    ├── README.md
    ├── vite.config.js
    ├── vitest.config.js                  # Frontend Vitest + jsdom + v8 80% coverage thresholds
    ├── tests/
    │   ├── setup.js                      # jest-dom matchers, <dialog> & URL.createObjectURL mocks
    │   ├── frontend-utils.test.js        # CSV injection, local NLP & priority matrix unit tests
    │   └── components/                   # RTL suites (ComplaintFormDialog, ComplaintTable, AuthDialog, ChatbotWidget, FilterToolbar, OfficerSuggestReplyAndAiConfig, TriageHubView, NotificationCenterView, LiveTicketThread, FeedbackImpactView, offlineQueue)
    ├── public/
    │   ├── favicon.svg
    │   ├── manifest.webmanifest          # PWA manifest
    │   └── sw.js                         # Service worker & push click handler
    ├── backend/
    │   ├── .env.example
    │   ├── package.json
    │   ├── tsconfig.json                 # Strict TypeScript build config (allowJs: false -> dist/)
    │   ├── tsconfig.typecheck.json       # Full typecheck config including scripts/ & tests/**/*.ts
    │   ├── vitest.config.ts              # Backend Vitest + v8 80% coverage thresholds
    │   ├── server.ts                     # Express 5 app, health probes & graceful shutdown
    │   ├── seed.ts                       # Explicit database seeding CLI
    │   ├── seedData.ts                   # Default RBAC users, config, KB & tickets
    │   ├── scripts/seedReset.ts          # Clean wipe & deterministic re-seed CLI (npm run seed:reset)
    │   ├── config/db.ts                  # MongoDB connection, disconnect & requireDatabase
    │   ├── middleware/
    │   │   ├── requestLogger.ts          # Express.Request augmentation, X-Request-Id & Pino HTTP log
    │   │   ├── validate.ts               # Express 5-safe typed Zod validation middleware
    │   │   └── errorHandler.ts           # Centralized error & 404 normalization middleware
    │   ├── schemas/
    │   │   ├── authSchemas.ts            # Zod schemas & DTOs for /api/auth/*
    │   │   ├── complaintSchemas.ts       # Zod schemas & DTOs for /api/complaints/* (incl. expected_version & rich comments)
    │   │   ├── aiAndUploadSchemas.ts     # Zod schemas & DTOs for /api/ai/* & /api/upload
    │   │   ├── kbAndNotificationSchemas.ts # Zod schemas & DTOs for /api/kb* & legacy notifications
    │   │   ├── notificationSystemSchemas.ts # Zod schemas & DTOs for preferences, templates, DLQ, digests & tracking
    │   │   ├── collabSchemas.ts          # Zod schemas & DTOs for /api/collab/* (edit/delete, reactions, read, watchers, canned)
    │   │   ├── feedbackSchemas.ts        # Zod schemas & DTOs for /api/feedback/* (surveys, anonymous CAPTCHA, privacy, YSWD)
    │   │   ├── adminSchemas.ts           # Zod schemas & DTOs for /api/admin/* & SSRF URL checks
    │   │   ├── governanceSchemas.ts      # Zod schemas & DTOs for SOS, parent, assets, budgets & DR
    │   │   └── triageSchemas.ts          # Zod schemas & DTOs for /api/triage/* (clusters, assign, rules, eval)
    │   ├── models/index.ts               # Typed Mongoose 9 schemas & HydratedDocument interfaces
    │   ├── services/
    │   │   ├── complaintHelpers.ts       # Redaction (incl. internal-note filtering), sorting, ID gen, load balancer, audit
    │   │   ├── slaService.ts             # Working-day SLA sweep, escalation & scheduler stop
    │   │   ├── opsAndBackupService.ts    # Real-time ops metrics, NAAC/NBA/IQAC & DR snapshots
    │   │   ├── llm/                      # Provider-agnostic LLM adapters (OpenAI/Claude/Gemini/Ollama), PII masker, pricing & guardrails
    │   │   ├── rag/                      # Embeddings, policy docs, Atlas/local vector store & multi-turn session memory
    │   │   ├── triage/                   # Incident clustering, skill/shift auto-assign, logistic SLA predictor, dynamic priority, IF-THEN rules & model eval
    │   │   ├── notifications/            # BullMQ/Redis + fallback queue & DLQ, SMTP/Twilio/MSG91/WhatsApp/VAPID providers, EN/KN/HI/TA templates, preferences & digests
    │   │   ├── collab/                   # Socket.IO JWT hub (ticket/department rooms, presence, typing), Markdown sanitizer, @mentions, canned responses & watchers
    │   │   └── feedback/                 # CSAT/NPS category surveys & reminders, HMAC CAPTCHA + AES-256-GCM anonymous portal, scorecards, badges, Campus Hero & You Said We Did
    │   ├── routes/
    │   │   ├── authRoutes.ts             # /api/auth/* (JWT, 2FA, SSO, sessions, lockout)
    │   │   ├── complaintRoutes.ts        # /api/complaints/* & /complaints/* CRUD + optimistic concurrency + workflows
    │   │   ├── aiAndUploadRoutes.ts      # /api/ai/* & /api/upload (multer + magic bytes)
    │   │   ├── kbAndNotificationRoutes.ts # /api/kb*, /api/notifications*, /api/events (SSE)
    │   │   ├── notificationSystemRoutes.ts # /api/notifications/{preferences,push,templates,delivery-logs,track,webhooks,queue,failed-jobs,digests,dispatch}
    │   │   ├── collabRoutes.ts           # /api/collab/* (presence, comment edit/delete/reactions/read, watchers, mentionables, canned responses)
    │   │   ├── feedbackRoutes.ts         # /api/feedback/* (survey templates/reminders, zero-login anonymous portal, scorecards, recognition, privacy, You Said We Did)
    │   │   ├── adminRoutes.ts            # /api/config & /api/admin/* (backup, archive, ERP)
    │   │   ├── governanceRoutes.ts       # SOS, bulletin, parent portal, polls, assets, budgets
    │   │   └── triageRoutes.ts           # /api/triage/* (clusters, smart assign, at-risk, rescore, rules, eval)
    │   ├── tests/
    │   │   ├── hardening.test.ts         # Errors, Zod (all 6 modules), Pino, probes & shutdown tests
    │   │   ├── v4-upgrades.test.ts       # TOTP, AI, SLA working-day, DR & OpenAPI unit tests
    │   │   ├── security-and-api.test.ts  # Live API RBAC, PII, SSRF, upload & contract tests
    │   │   └── integration/              # Vitest + Supertest + mongodb-memory-server suites (auth, complaints, sos-and-governance, rbac, core-services, ai-llm-guardrails, triage, notifications, collab, feedback-impact)
    │   └── utils/
    │       ├── errors.ts                 # Typed AppError hierarchy, ErrorCode & ErrorDetail
    │       ├── logger.ts                 # Pino structured JSON logger with redaction
    │       ├── security.ts               # Typed scrypt, JWT, TOTP, RBAC, sanitizer & SSRF
    │       ├── nlpEngine.ts              # Typed NLP classifier, duplicate matcher & predictor
    │       ├── aiAdvancedEngine.ts       # Typed sentiment, media scan, chatbot & translation
    │       ├── openapi.ts                # OpenAPI 3.0.3 spec & Swagger HTML renderer
    │       └── notifications.ts          # SSE hub (with shutdown drain) & multi-channel push
    └── src/
        ├── App.jsx                       # Modular top-level workspace orchestrator
        ├── main.jsx                      # Entry point & PWA service worker registration
        ├── index.css                     # Light/dark design tokens (color-scheme)
        ├── i18n/translations.js          # EN / KN / HI / TA localization dictionary
        ├── services/apiClient.js         # Centralized REST API client with structured errors
        ├── hooks/useToasts.js            # Toast notification state hook
        ├── utils/
        │   ├── exporters.js              # CSV (formula-safe), JSON, PDF & Excel exporters
        │   └── localIntelligence.js      # Offline NLP, duplicate check, SLA & prediction helpers
        ├── constants/
        │   ├── catalog.js                # Categories, roles, zones, departments & assignees
        │   ├── demoData.js               # Demo accounts, config, KB & sample complaints
        │   └── complaints.js             # Barrel export for constants & helpers
        ├── styles/                       # Modular CSS (app, layout, table-board, dialogs, views)
        └── components/                   # 25+ React 19 UI components
```

---

## 🛠 Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, **Socket.IO Client** (with SSE fallback), CSS Custom Properties (`light-dark()`, `@container`, `<dialog>`, Popover API), `jspdf`, `jspdf-autotable`, `write-excel-file`, `qrcode` |
| **Backend** | Node.js 22, Express 5, Mongoose 9, **Strict TypeScript (`allowJs: false` + `tsx`)**, **Socket.IO** (JWT rooms + SSE fallback), **BullMQ + Redis (`ioredis`)** (with in-process fallback), **Nodemailer**, **Zod**, **Pino**, `jsonwebtoken`, `multer`, Server-Sent Events (SSE), built-in `crypto.scryptSync` & VAPID ES256 |
| **AI & RAG** | Provider-agnostic LLM adapters (**OpenAI**, **Anthropic Claude**, **Google Gemini**, **local Ollama** + built-in **`nlpEngine`** fallback), **MongoDB Atlas Vector Search (`$vectorSearch`)** & local hybrid cosine index, PII masking, prompt-injection guardrails, SSE token streaming |
| **Tooling & QA** | **Vitest 5**, **Supertest**, **`mongodb-memory-server`**, **React Testing Library + jsdom**, **Playwright**, **`@axe-core/playwright` (WCAG 2.1 A/AA)**, `node:test`, Oxlint, Prettier, Husky, Commitlint (Conventional Commits), Docker multi-stage builds, GitHub Actions CI/CD |
| **Database** | MongoDB 8 (`mongodb://localhost:27017/complaint_management` by default) |

---

## 💿 Option A: Standalone Windows `.exe` Installer (Recommended for End Users)

No Node.js or `npm` setup is required on the target Windows machine:

1. Download **`installer/Campus-CMS-Setup.exe`** (see [installer/README.md](installer/README.md)).
2. Double-click **`Campus-CMS-Setup.exe`**, choose your install path (default `%LOCALAPPDATA%\CampusCMS`), and click **Install Now**.
3. The installer creates Desktop & Start Menu shortcuts, registers an uninstaller (`Uninstall-Campus-CMS.exe`), and launches **`Campus-CMS.exe`**, which starts the bundled server and opens `http://localhost:5000` in your browser.

For silent deployment or rebuilding the `.exe` from C# source:
```powershell
# Silent install
.\installer\Campus-CMS-Setup.exe --silent --dir="C:\CampusCMS"

# Rebuild Campus-CMS-Setup.exe from source
powershell -ExecutionPolicy Bypass -File .\installer\src\build-installer.ps1
```

---

## 🚀 Option B: Developer Setup (From Source)

### Prerequisites
- **Node.js** v20+ (recommended Node v22 LTS)
- **MongoDB** running locally on port `27017` (or set `MONGODB_URI`)

### 1. Install Dependencies
```bash
# Install root tooling (Oxlint, Prettier, Husky, Commitlint)
npm install

# Install frontend dependencies
npm --prefix complaint-management-frontend install

# Install backend dependencies (Zod, Pino, TypeScript, tsx, Express 5, Mongoose 9)
npm --prefix complaint-management-frontend/backend install
```

### 2. Environment Variables (Optional)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | Runtime mode (`development` \| `production` \| `test`) |
| `PORT` | `5000` | Express server port |
| `MONGODB_URI` | `mongodb://localhost:27017/complaint_management` | MongoDB connection string |
| `LOG_LEVEL` | `info` (`silent` in `test`) | Pino JSON log level (`fatal` \| `error` \| `warn` \| `info` \| `debug` \| `trace` \| `silent`) |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | Max milliseconds to drain HTTP/SSE/MongoDB on `SIGTERM`/`SIGINT` |
| `JWT_SECRET` | auto-generated (`.jwt-secrets.json`) | Secret key for signing JWT access tokens (48-byte CSPRNG if env unset) |
| `JWT_REFRESH_SECRET` | auto-generated (`.jwt-secrets.json`) | Secret key for signing rotating JWT refresh tokens |
| `CORS_ORIGINS` | `localhost` origins | Comma-separated allowed CORS origins |
| `EMAIL_WEBHOOK_URL` | `""` | Optional public `https://` webhook for live Email delivery |
| `SMS_WEBHOOK_URL` | `""` | Optional public `https://` webhook for live SMS delivery |
| `WHATSAPP_WEBHOOK_URL` | `""` | Optional public `https://` webhook for live WhatsApp delivery |
| `RATE_LIMIT_MAX` | `300` (`5000` in E2E) | Optional per-minute global rate limit override |
| `AUTH_RATE_LIMIT_MAX` | `25` (`200` in E2E) | Optional per-minute `/api/auth/*` rate limit override |
| `SKIP_AUTO_DB_CONNECT` | `false` (`true` in Vitest) | Skips automatic MongoDB connect in `server.ts` for in-memory test runs |
| `E2E_PORT` / `E2E_BASE_URL` | `5000` / `http://127.0.0.1:5000` | Port & target URL used by Playwright E2E runner |
| `LLM_PROVIDER` | `local` | Active LLM adapter (`local` \| `openai` \| `anthropic` \| `gemini` \| `ollama`) |
| `LLM_MODEL` | provider default | Model override (e.g., `gpt-4o-mini`, `claude-3-5-haiku-latest`, `gemini-2.0-flash`, `llama3.2`) |
| `LLM_TIMEOUT_MS` / `LLM_MAX_RETRIES` | `12000` / `2` | LLM request timeout and exponential-backoff retry count |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` | `""` | Provider API keys (used only when Admin enables **Allow external AI**) |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Local Ollama endpoint for on-premise open-weight LLMs |
| `VECTOR_SEARCH_MODE` / `VECTOR_INDEX_NAME` | `local` / `cms_vector_index` | RAG vector backend (`atlas` for MongoDB Atlas `$vectorSearch`, `local` for hybrid cosine index) |
| `RAG_USE_PROVIDER_EMBEDDINGS` | `false` | Set `true` to use provider embeddings instead of deterministic local 128-dim embeddings |
| `REDIS_URL` | `""` (in-process fallback) | Redis URL for BullMQ outbound notification queue (`redis://localhost:6379`) |
| `NOTIFICATION_MAX_ATTEMPTS` / `NOTIFICATION_RETRY_BASE_MS` | `3` / `1000` | Outbound notification retry count & exponential backoff base delay |
| `NOTIFICATION_PUBLIC_BASE_URL` / `NOTIFICATION_WEBHOOK_SECRET` | `http://localhost:5000` / `""` | Base URL for open-tracking pixels & shared secret for provider delivery webhooks |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | sandbox JSON transport | Real Nodemailer SMTP email settings for HTML notifications & digests |
| `SMS_PROVIDER` / `TWILIO_*` / `MSG91_*` | `twilio` (sandbox) | SMS gateway selection (`twilio` \| `msg91`) and credentials |
| `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_ACCESS_TOKEN` | sandbox | Meta WhatsApp Cloud API credentials (`WHATSAPP_API_VERSION=v21.0`) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | auto-generated dev P-256 | RFC 8292 VAPID keys for authenticated browser Web Push |
| `DIGEST_DAILY_HOUR_UTC` | `3` (08:30 IST) | UTC hour for automated daily & Monday weekly digest batch dispatch |
| `CAPTCHA_HMAC_SECRET` / `ANON_CONTACT_ENCRYPTION_KEY` | CSPRNG / JWT-derived | HMAC signing secret for anonymous CAPTCHA & AES-256-GCM key for optional encrypted anonymous contact |
| `ANON_SUBMIT_RATE_LIMIT_MAX` | `10` | Per-minute IP rate limit for zero-login anonymous submissions & replies |
| `DISABLE_SCHEDULED_REPORTS_CRON` | `false` (`true` in `test`) | Disables background weekly/monthly scheduled analytics report email cron |
| `ANALYTICS_REPORT_POLL_MS` | `900000` (15m) | Poll interval (ms) for checking due scheduled analytics reports |
| `WEBAUTHN_RP_ID` / `WEBAUTHN_RP_NAME` / `WEBAUTHN_ORIGIN` | `localhost` / `http://localhost:5173` | Relying Party identity & origin for WebAuthn/Passkey ceremonies |
| `WEBAUTHN_CHALLENGE_SECRET` | `JWT_SECRET` fallback | HMAC secret signing single-use WebAuthn challenges |
| `FIELD_ENCRYPTION_KEYS` / `FIELD_ENCRYPTION_ACTIVE_KEY_ID` | `k1` (dev fallback) | Comma-separated AES-256-GCM keyring (`k1:<hex64>,k2:<hex64>`) & active key ID for rotation |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | `""` (math CAPTCHA fallback) | Cloudflare Turnstile keys for public-form bot protection |
| `HIBP_LIVE_CHECK` | `false` (offline k-anonymity fallback) | Set `true` to query live Have I Been Pwned 5-char SHA-1 range API |
| `CSP_REPORT_ONLY` | `true` (`false` to enforce) | Emits `Content-Security-Policy-Report-Only` when `true` or `Content-Security-Policy` when `false` |
| `DISABLE_RETENTION_PURGE_CRON` / `RETENTION_PURGE_POLL_MS` | `false` / `86400000` (24h) | Controls background DPDP/GDPR data-retention auto-purge scheduler |
| `MQTT_BRIDGE_SECRET` | `cms-mqtt-bridge-dev` | Shared secret authenticating `POST /api/iot/ingest/mqtt-bridge` from Mosquitto/EMQX/HiveMQ |
| `IOT_SIMULATOR_API_KEY` | `cms-iot-dev-key-2026` | Device API key used by `npm run simulate:sensors` |
| `TELEGRAM_WEBHOOK_SECRET` / `SLACK_SIGNING_SECRET` / `TEAMS_BOT_SECRET` | dev fallback | Cryptographic signing secrets for Telegram, Slack (HMAC + 5m replay window), and MS Teams bots |
| `WHATSAPP_APP_SECRET` / `WHATSAPP_VERIFY_TOKEN` | dev fallback | WhatsApp Cloud API `X-Hub-Signature-256` verification & `GET` hub challenge token |
| `GOOGLE_CALENDAR_CLIENT_ID` / `OUTLOOK_CALENDAR_CLIENT_ID` | demo client IDs | OAuth 2.0 client IDs for Google Calendar & Microsoft Outlook sync (`CALENDAR_OAUTH_LIVE=true` for live push) |
| `SCIM_BEARER_TOKEN` / `DISABLE_ERP_SYNC_CRON` | dev token / `false` | SCIM 2.0 RFC 7644 Bearer token & scheduled ERP/LMS sync cron toggle (`ERP_SYNC_POLL_MS=900000`) |
| `WEBHOOK_LIVE_DELIVERY` | `false` (sandbox) | Set `true` to deliver outbound HMAC-SHA256 webhooks to live public HTTPS endpoints |
| `INBOUND_EMAIL_WEBHOOK_SECRET` / `IMAP_HOST` / `IMAP_PORT` / `IMAP_MAILBOX` | dev secret / `993` / `INBOX` | Email-to-Ticket inbound webhook shared secret and IMAP mailbox configuration |
| `FCM_SERVER_KEY` / `APNS_KEY_ID` / `APPLE_TEAM_ID` | sandbox / `TEAMID1234` | Native Android FCM & iOS APNs push credentials and iOS Universal Links Team ID |
| `ANDROID_SHA256_CERT_FINGERPRINT` / `UNIVERSAL_LINK_HOST` | dev cert / `cms.campus.edu` | Android App Links (`assetlinks.json`) signing fingerprint & Universal Links host |
| `CAMPUS_GEOFENCE_LAT` / `CAMPUS_GEOFENCE_LNG` / `CAMPUS_GEOFENCE_RADIUS_M` | `12.9716` / `77.5946` / `1500` | Campus GPS center coordinates and geofence perimeter radius (meters) |
| `OBJECT_STORAGE_PROVIDER` / `OBJECT_STORAGE_BUCKET` / `OBJECT_STORAGE_REGION` | `local` / `campus-cms-media` / `ap-south-1` | Object storage backend (`local` \| `s3` \| `minio` \| `azure`), bucket & region |
| `OBJECT_STORAGE_ENDPOINT` / `OBJECT_STORAGE_ACCESS_KEY` / `OBJECT_STORAGE_SECRET_KEY` | `""` (local) | MinIO/S3 endpoint & SigV4 signing credentials (`AZURE_STORAGE_ACCOUNT` / `AZURE_STORAGE_KEY` for Azure Blob) |
| `CLAMAV_ENABLED` / `CLAMAV_HOST` / `CLAMAV_PORT` | `false` / `127.0.0.1` / `3310` | Enable live ClamAV TCP `zINSTREAM` scanning (built-in EICAR/PE/ELF guard active when `false`) |
| `ATLAS_SEARCH_ENABLED` | `false` (MiniSearch fuzzy fallback) | Enable MongoDB Atlas `$search` fuzzy index for `/api/scale/search` |
| `OTEL_SERVICE_NAME` / `OTEL_EXPORTER_OTLP_ENDPOINT` | `campus-cms-backend` / `""` | OpenTelemetry service name & OTLP collector endpoint for W3C `traceparent` spans |
| `SENTRY_DSN` / `SENTRY_ENVIRONMENT` / `SENTRY_TRACES_SAMPLE_RATE` | `""` / `NODE_ENV` / `0.2` | Backend Sentry error & performance monitoring configuration |
| `VITE_SENTRY_DSN` / `VITE_SENTRY_ENV` | `""` / `production` | Frontend Sentry error capture configuration (`src/services/sentryClient.js`) |
| `VITE_API_URL` | `http://localhost:5000` | Frontend API base URL |

### 3. Quick Start on Localhost (One Command)
From the repository root:
```powershell
# Launches Express Backend (http://localhost:5000) + Vite Frontend (http://localhost:5173)
powershell -ExecutionPolicy Bypass -File .\start-local.ps1
```
Or run backend and frontend separately using root `package.json` scripts:
```bash
npm run dev:backend     # Express API with tsx hot-watch on http://localhost:5000
npm run dev:frontend    # Vite React dev server on http://localhost:5173
npm run build           # Compile strict backend TypeScript + Vite production bundle
npm run seed            # Optional explicit database seeding
npm run seed:reset      # Wipe all collections & re-seed a clean database
npm run test:unit       # Run frontend & backend unit tests (no MongoDB required)
npm run test:frontend   # Run frontend utils + RTL component tests (80% coverage gate)
npm run test:backend    # Run backend unit + Vitest/Supertest/mongodb-memory-server tests (80% gate)
npm run test:e2e        # Run Playwright golden paths + axe-core WCAG 2.1 A/AA checks
npm test                # Run full frontend & backend coverage-gated suites
```
VS Code debugging is pre-configured in [complaint-management-frontend/.vscode/launch.json](complaint-management-frontend/.vscode/launch.json) for attaching breakpoints to the Express API, security tests, frontend tests, and Chrome.

### Demo Accounts (Password: `Password@123`)
| Role | Email |
| :--- | :--- |
| **Student** | `student@campus.edu` |
| **Faculty** | `faculty@campus.edu` |
| **Department Coordinator** | `coord@campus.edu` / `itcoord@campus.edu` |
| **HOD** | `hod@campus.edu` |
| **Hostel Warden** | `warden@campus.edu` |
| **Statutory Committee (Anti-Ragging / ICC / SC-ST)** | `committee@campus.edu` |
| **Administrator** | `admin@campus.edu` |
| **Super Administrator** | `superadmin@campus.edu` |

> **Offline Preview**: If MongoDB is not running locally, click **Launch Demo Mode** on the status banner to explore every UI/UX workflow in browser memory.

---

## 📡 API Endpoints Overview

- **Health Probes & Docs**: `GET /api/health/live`, `GET /api/health/ready`, `GET /health`, `GET /api/info`, `GET /api/docs` (Swagger UI), `GET /api/docs/openapi.json`
- **Auth, 2FA, SSO & Sessions**: `POST /api/auth/login`, `POST /api/auth/register`, `POST /api/auth/sso`, `POST /api/auth/2fa/setup`, `POST /api/auth/2fa/verify`, `POST /api/auth/2fa/disable`, `GET /api/auth/sessions`, `DELETE /api/auth/sessions/:sessionId`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Complaints & Workflows**: `GET/POST /api/complaints`, `PUT/PATCH/DELETE /api/complaints/:id`, `GET /api/complaints/stats`, `GET /api/complaints/track/:ticketId`, `POST /api/complaints/check-duplicates`, `POST /api/complaints/:id/subtasks`, `PATCH /api/complaints/:id/subtasks/:subId`, `POST /api/complaints/:id/esign`, `POST /api/complaints/:id/evidence`, `POST /api/complaints/:id/ai-summary`, `POST /api/complaints/:id/parent-consent`
- **SOS, Governance & Compliance**: `POST /api/sos`, `GET /api/public/bulletin`, `GET /api/parent/track`, `GET/POST/PATCH /api/appointments`, `GET/POST /api/polls`, `POST /api/polls/:id/vote`, `GET/POST/PATCH /api/assets`, `GET/POST /api/budgets`, `GET/POST /api/campuses`, `GET /api/compliance/report`, `GET /api/analytics/evaluation`
- **AI, RAG & Uploads**: `POST /api/ai/classify`, `POST /api/ai/sentiment`, `POST /api/ai/inspect-media`, `POST /api/ai/translate`, `POST /api/ai/chatbot` (JSON + SSE streaming, RAG citations & session memory), `POST /api/ai/suggest-reply` (officer-only editable draft), `GET /api/ai/status`, `POST /api/ai/rag/reindex`, `GET /api/ai/predictions`, `POST /api/upload`
- **Advanced Smart Triage**: `GET /api/triage/clusters`, `POST /api/triage/clusters/run`, `POST /api/triage/clusters/:clusterId/propagate`, `POST /api/triage/assign`, `GET /api/triage/at-risk`, `POST /api/triage/rescore`, `GET/POST/PATCH/DELETE /api/triage/rules`, `POST /api/triage/rules/simulate`, `GET /api/triage/evaluate`
- **Knowledge Base & Production Notifications**: `GET/POST /api/kb`, `POST /api/kb/:id/helpful`, `GET /api/notifications`, `POST /api/notifications/read-all`, `POST /api/notifications/test`, `GET/PUT /api/notifications/preferences`, `GET /api/notifications/push/vapid-public-key`, `POST/DELETE /api/notifications/push/subscribe`, `GET/POST/PUT/DELETE /api/notifications/templates`, `POST /api/notifications/templates/preview`, `GET /api/notifications/delivery-logs`, `GET /api/notifications/track/open/:deliveryId`, `POST /api/notifications/webhooks/delivery`, `GET /api/notifications/queue/stats`, `GET /api/notifications/failed-jobs`, `POST /api/notifications/failed-jobs/:dlqId/retry`, `POST /api/notifications/failed-jobs/retry-all`, `DELETE /api/notifications/failed-jobs/:dlqId`, `GET /api/notifications/digests/preview`, `POST /api/notifications/digests/run`, `POST /api/notifications/dispatch`, `GET /api/events` (SSE)
- **Real-Time Collaboration (Socket.IO + REST)**: Socket.IO events (`ticket:join`, `ticket:leave`, `presence:update`, `typing:start`, `typing:stop`, `typing:update`, `comment:created`, `comment:updated`, `comment:deleted`, `comment:reacted`, `thread:read`, `watchers:updated`, `ticket:updated`), plus REST endpoints `GET /api/collab/tickets/:id/presence`, `PATCH/DELETE /api/collab/tickets/:id/comments/:commentId`, `POST /api/collab/tickets/:id/comments/:commentId/reactions`, `POST /api/collab/tickets/:id/read`, `GET /api/collab/tickets/:id/watchers`, `POST/DELETE /api/collab/tickets/:id/watch`, `GET /api/collab/mentionables`, `GET/POST/PATCH/DELETE /api/collab/canned-responses`
- **Feedback, Anonymous Portal, Scorecards & Recognition**: `GET/PUT /api/feedback/survey-templates`, `POST /api/feedback/survey-reminders/run`, `GET /api/feedback/anonymous/captcha`, `POST /api/feedback/anonymous/submit`, `GET /api/feedback/anonymous/track/:token`, `POST /api/feedback/anonymous/reply/:token`, `GET /api/feedback/scorecards`, `GET /api/feedback/recognition`, `PUT /api/feedback/privacy`, `GET /api/feedback/you-said-we-did`
- **Enterprise Analytics, Forecasting, Custom BI & Prometheus/Grafana**: `GET /api/analytics/dashboard`, `GET /api/analytics/forecast`, `GET /api/analytics/drilldown`, `POST /api/analytics/nl-query`, `POST /api/analytics/reports/preview`, `GET/POST /api/analytics/reports`, `PATCH/DELETE /api/analytics/reports/:reportId`, `POST /api/analytics/reports/:reportId/clone`, `POST /api/analytics/reports/:reportId/run-schedule`, `POST /api/analytics/schedules/run-due`, `GET /api/analytics/grafana-dashboard`, `GET /api/analytics/prometheus`, `GET /metrics`
- **Enterprise Security (WebAuthn, RBAC Matrix, Hash-Chain Audit, AES-256-GCM & Extras)**: `GET /api/security/webauthn/credentials`, `POST /api/security/webauthn/{register,login,2fa}/{options,verify}`, `DELETE /api/security/webauthn/credentials/:credentialId`, `GET /api/security/rbac/permissions`, `GET /api/security/rbac/my-permissions`, `GET/POST /api/security/rbac/roles`, `PUT/DELETE /api/security/rbac/roles/:roleName`, `POST /api/security/rbac/migrate`, `GET /api/security/audit/verify`, `POST /api/security/audit/backfill`, `GET /api/security/encryption/status`, `POST /api/security/encryption/rotate`, `GET/POST /api/security/captcha{/verify}`, `POST /api/security/password-breach-check`, `GET /api/security/headers-review`, `PUT /api/security/settings`, `POST /api/security/csp-report`
- **Privacy Compliance (India DPDP Act / GDPR)**: `GET/POST /api/privacy/consents`, `GET /api/privacy/export-my-data`, `GET/POST /api/privacy/erasure-requests`, `POST /api/privacy/erasure-requests/:requestId/review`, `GET/PUT /api/privacy/retention`, `POST /api/privacy/retention/run`
- **Unified Campus Services (Hostel, Mess, Transport, Lost & Found, Statutory Cells & Search)**: `GET /api/campus-services/search`, `GET/POST /api/campus-services/hostel/{rooms,room-changes,visitors,leave-passes}`, `POST /api/campus-services/hostel/rooms/:roomCode/maintenance`, `POST /api/campus-services/hostel/{room-changes,leave-passes}/:id/review`, `POST /api/campus-services/hostel/visitors/:id/checkout`, `GET/POST /api/campus-services/mess/{menu,ratings,inspections}`, `GET /api/campus-services/mess/trends`, `GET/POST /api/campus-services/transport/routes`, `POST /api/campus-services/transport/routes/:routeCode/{delay,incidents}`, `GET/POST /api/campus-services/lost-found`, `GET /api/campus-services/lost-found/:id/matches`, `POST /api/campus-services/lost-found/:id/{claim,verify-claim}`, `POST /api/campus-services/lost-found/expire`, `GET/POST /api/campus-services/statutory/cases`, `GET/PATCH /api/campus-services/statutory/cases/:id`, `POST /api/campus-services/statutory/cases/:id/evidence`, `GET /api/campus-services/statutory/compliance-report`
- **IoT Telemetry, Preventive Maintenance, Spare Parts, Floor Plans & Asset Lifecycle**: `GET/POST /api/iot/devices`, `POST /api/iot/ingest/{webhook,mqtt-bridge}`, `GET /api/iot/devices/:deviceId/telemetry`, `GET/POST /api/iot/rules`, `PATCH/DELETE /api/iot/rules/:id`, `GET /api/iot/work-orders`, `POST /api/iot/work-orders/generate-due`, `POST /api/iot/work-orders/:id/complete`, `GET/POST /api/iot/spare-parts`, `POST /api/iot/spare-parts/:sku/{consume,restock}`, `GET/POST /api/iot/floor-plans`, `GET /api/iot/assets/lifecycle`
- **Enterprise Integrations, Chat Bots, Calendar Sync, ERP/LMS/SCIM, Webhooks, Developer API & Email-to-Ticket**: `GET /api/integrations/bots/status`, `GET/POST /api/integrations/bots/{telegram,slack,teams,whatsapp}/webhook`, `POST /api/integrations/bots/simulate`, `GET /api/integrations/calendar/status`, `GET /api/integrations/calendar/ics/:token`, `POST /api/integrations/calendar/{ics/rotate,connect,sync}`, `GET/POST /api/integrations/erp/connectors`, `POST /api/integrations/erp/connectors/:id/sync`, `POST /api/integrations/erp/runs/:runId/conflicts/:conflictId/resolve`, `GET/POST /api/integrations/scim/v2/Users`, `GET/POST/PATCH/DELETE /api/integrations/webhooks`, `POST /api/integrations/webhooks/:id/test`, `GET/POST/DELETE /api/integrations/developer/{usage,keys}`, `GET /api/integrations/developer/sdk-snippets`, `GET /api/integrations/email/logs`, `POST /api/integrations/email/{inbound,imap/sync}`, plus Public Developer API v1 `GET /api/v1/{me,complaints,complaints/:id,stats,openapi.json}` & `POST /api/v1/complaints`
- **Mobile Companion & Offline-First PWA**: `GET /api/mobile/config`, `GET /.well-known/assetlinks.json`, `GET /.well-known/apple-app-site-association`, `GET /api/mobile/push/devices`, `POST /api/mobile/push/register`, `PUT /api/mobile/push/topics`, `DELETE /api/mobile/push/unregister`, `POST /api/mobile/push/broadcast`, `POST /api/mobile/geofence/validate`, `POST /api/mobile/sos/live-location/start`, `PATCH /api/mobile/sos/live-location/:sessionId`, `POST /api/mobile/sos/live-location/:sessionId/stop`, `GET /api/mobile/sos/live-sessions`
- **Scale, Performance, Object Storage & Multi-Tenant**: `GET /api/scale/cache/stats`, `POST /api/scale/cache/invalidate`, `GET /api/scale/complaints/cursor`, `GET /api/scale/search`, `GET /api/scale/indexes/explain`, `GET /api/scale/storage/status`, `POST /api/scale/storage/{presign-upload,upload,lifecycle/rules,lifecycle/run}`, `GET /api/scale/storage/presigned/:objectKey`, `GET /api/scale/tenants/branding`, `GET /api/scale/tenants`, `POST /api/scale/tenants/onboard`, `PATCH /api/scale/tenants/:tenantId`
- **Release v5.0.0 (Feature Flags, What's New & SRE Observability)**: `GET /api/release/whats-new`, `GET /api/release/observability/status`, `GET /api/release/flags`, `POST /api/release/flags`, `PUT /api/release/flags/:key`, `DELETE /api/release/flags/:key`
- **Admin, Ops & DR**: `GET /api/config`, `PUT /api/admin/config`, `GET /api/admin/users`, `PATCH /api/admin/users/:id`, `GET /api/admin/audit-logs`, `POST /api/admin/reports/run`, `POST /api/admin/archive`, `GET /api/ops/metrics`, `GET /api/ops/backup`, `POST /api/ops/restore`, `POST /api/admin/erp-sync`

---

## 🔒 Security Hardening & Vulnerability Controls

- **Zero Known Dependency Vulnerabilities**: `npm audit` reports `0 vulnerabilities` across root, frontend, and backend (`xlsx` replaced with `write-excel-file`).
- **Schema Validation & Consistent Error Hygiene**: Strict Zod validation across core routes, centralized error handler (suppressing stack traces in production), and sensitive-field redaction in Pino logs.
- **Authentication & Token Hygiene**: Salted `crypto.scryptSync` password hashing (`timingSafeEqual`), JWT access + rotating single-use refresh tokens, 5-attempt account lockout, and auto-generated CSPRNG secrets (`.jwt-secrets.json`, gitignored).
- **RBAC & PII Protection**: Server-enforced role checks (`Student`, `Faculty`, `Department Coordinator`, `HOD`, `Administrator`, `Super Administrator`), strict comment author/role binding from JWT, survey ownership checks, redacted public SSE broadcasts, and redacted public `/api/config` responses.
- **Injection, SSRF & Upload Guards**: Prototype-pollution (`__proto__`, `constructor`, `prototype`), NoSQL `$`/`.`, and `<script>` sanitization; SSRF blocking (`isSafeExternalUrl`) for webhooks/ERP URLs; CSV formula-injection neutralization (`'`); extension + magic-byte verification on uploads with sandboxed `/uploads` CSP headers; strict CORS allowlist and security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`).

---

## 🧪 Testing Strategy & Full-Platform Verification (v5.0.0)

- **Backend Integration, Socket.IO & Full Platform Suites (`Vitest` + `Supertest` + `socket.io-client` + `mongodb-memory-server`)**: Isolated in-memory MongoDB suites in `backend/tests/integration/` covering Auth, Complaints, SOS & Governance, Core Services, **AI LLM/RAG/Guardrails** (`ai-llm-guardrails.test.ts`), **Advanced Smart Triage** (`triage.integration.test.ts`), **Production Notifications** (`notifications.integration.test.ts`), **Real-Time Collaboration** (`collab.integration.test.ts`), **Feedback, Anonymous Reporting & Recognition** (`feedback-impact.integration.test.ts`), **Enterprise Analytics & BI** (`analytics.integration.test.ts`), **Enterprise Security & DPDP/GDPR Privacy** (`security-privacy.integration.test.ts`), **Unified Campus Services Suite** (`campus-services.integration.test.ts`), **IoT Telemetry, Anomaly Auto-Ticketing, PM, Spare Parts, Floor Plans & Asset Lifecycle** (`iot-assets.integration.test.ts`), **Enterprise Integrations, Chat Bots, Calendar Sync, ERP/LMS/SCIM, HMAC Webhooks, Developer API & Email-to-Ticket** (`integrations.integration.test.ts`), **Native Mobile Push, Campus Geofence, Universal/App Links & Live SOS GPS Sharing** (`mobile-pwa.integration.test.ts`), **Redis Cache/Rate-Limiting, Cursor Pagination, IXSCAN Explain, Typo-Tolerant Search, Multi-Cloud Storage/ClamAV/Lifecycle & Cross-Tenant Isolation** (`scale-multitenant.integration.test.ts`), **v5.0.0 OpenTelemetry Tracing, Sentry, What's New & DB Feature Flags** (`release-v5.integration.test.ts`), and a full RBAC denial matrix (`401`/`403`).
- **Frontend Component Tests (`Vitest` + `React Testing Library` + `jsdom`)**: Suites in `complaint-management-frontend/tests/components/` testing `ComplaintFormDialog`, `ComplaintTable`, `AuthDialog`, `ChatbotWidget`, `FilterToolbar`, `DetailDialog`, `AdminConsole`, `TriageHubView`, `NotificationCenterView`, `LiveTicketThread`, `FeedbackImpactView`, `AnalyticsSuiteView`, `SecurityPrivacyHubView`, `CampusServicesHubView`, `IotFacilityHubView`, upgraded `CampusMapView`, `IntegrationsHubView`, `MobilePwaHubView`, `ScaleMultiTenantHubView` + `VirtualizedList`, **v5.0.0 UX Polish (`CommandPalette`, `KeyboardShortcutsModal`, `OnboardingTourModal`, `WhatsNewModal`, `EmptyStateIllustration`, `sentryClient` & 9-language + RTL Urdu 100% i18n coverage)** (`ReleaseUxPolish.test.jsx`), and `offlineQueue`.
- **E2E & Accessibility (`Playwright` + `@axe-core/playwright`)**: Golden-path browser tests in `e2e/golden-paths.spec.ts` and WCAG 2.0/2.1 A/AA automated audits in `e2e/accessibility.spec.ts`.
- **Load-Testing Playbook**: Ready-to-run Artillery Socket.IO and k6 concurrent-conflict benchmark scripts plus Redis Adapter horizontal scaling notes in [docs/load-testing-realtime.md](docs/load-testing-realtime.md).
- **Deterministic DB Reset & 80% Coverage Gate**: `npm run seed:reset` wipes and re-seeds all collections before tests; CI enforces **≥ 80% lines/statements, ≥ 75% functions, ≥ 65% branches** on both backend and frontend and uploads `coverage-reports` and `playwright-report-and-traces` as GitHub Actions artifacts.

| Suite | Runner & Tools | Verified Coverage / Result | CI Gate |
| :--- | :--- | :--- | :--- |
| **Frontend Unit & Components** | `node:test` + Vitest 5 + RTL + jsdom | **94.85% lines** · 93.52% stmts · 95.58% funcs · 84.71% branches (19 RTL suites / 57 RTL + utils passing) | ≥ 80% lines/stmts, ≥ 75% funcs, ≥ 65% branches |
| **Backend Unit, Integration, Socket.IO & Services** | `node:test` + Vitest 5 + Supertest + `socket.io-client` + `mongodb-memory-server` | **88.90% lines** · 85.31% stmts · 85.67% funcs · 65.54% branches (18 integration suites / 84 integration + unit passing) | ≥ 80% lines/stmts, ≥ 75% funcs, ≥ 65% branches |
| **E2E Golden Paths & WCAG** | Playwright (Chromium) + `@axe-core/playwright` + MongoDB 8 | **9/9 passing** (6 golden paths + 3 WCAG 2.0/2.1 A/AA audits) | 0 critical/serious axe violations |
| **Container Build** | Docker 3-stage build | **Passing** | Image builds cleanly |

```bash
# One-time browser setup for local E2E runs
npx playwright install --with-deps chromium

# Run lint, format check, typecheck, coverage-gated tests & full build
npm run lint
npm run format:check
npm run typecheck:backend
npm run seed:reset            # Wipe & re-seed MongoDB cleanly
npm run test:frontend         # Frontend utils + RTL component tests (80% coverage gate)
npm run test:backend          # Backend unit + Supertest/mongodb-memory-server tests (80% coverage gate)
npm run build                 # Compile backend TS & frontend production bundle
npm run test:e2e              # Playwright golden paths + axe-core WCAG 2.1 A/AA audits
npx playwright show-report    # Open interactive Playwright HTML report & traces

# Run dependency vulnerability audits
npm audit
npm --prefix complaint-management-frontend audit
npm --prefix complaint-management-frontend/backend audit
```

---

## 🌿 Branches & Release Tags

- **Repository**: https://github.com/adithyaNeuralLab/Complaint-Management-System-CMS-.git
- **`main`**: Production-ready stable branch (`v5.0.0` Grand Launch Release — Kubernetes/Helm/Terraform + Canary/Blue-Green CI + Cloud Backup/Restore Drills, OpenTelemetry W3C Tracing + Sentry + Loki/ELK + Grafana SRE Alerts, Dependabot + CodeQL + Trivy + CycloneDX SBOM + Cosign, Self-Hosted Feature Flags + In-App What's New, Command Palette `Ctrl+K` / Shortcuts `?` / Role Onboarding Tour / Empty-State SVGs / Skeletons / Dark Mode / **9-Language i18n + RTL Urdu**, VitePress Docs Site + OSS Governance + Windows Installer `v5.0.0` Metadata; plus full v4.0–v4.15 Enterprise Platform)
- **`develop`**: Active integration branch
- **`feature/v5-launch-release`**: v5.0.0 Grand Launch — Kubernetes manifests, Helm chart (staging/production), Terraform AWS sample, Canary/Blue-Green & backup/restore-drill CI, OpenTelemetry/Sentry/Loki/ELK/Grafana SRE alerts, Dependabot/CodeQL/Trivy/CycloneDX SBOM/Cosign, DB Feature Flags & What's New modal, Command Palette/Shortcuts/Role Tour/Skeletons/Empty States/Dark Mode/9-Language (+ RTL Urdu) i18n, VitePress docs site, OSS governance files, CHANGELOG, demo script & Day 1–15 regression checklist
- **`feature/scale-multitenant-perf`**: Redis caching & distributed rate limiting, cursor pagination + compound/text MongoDB indexes (`explain()`), typo-tolerant global search, multi-cloud object storage (Local/S3/MinIO/Azure) + pre-signed URLs + thumbnails + ClamAV + lifecycle rules, frontend `React.lazy` code splitting + `VirtualizedList` + lazy images + bundle analysis + `lighthouserc.json`, true multi-tenant isolation & Super-Admin onboarding wizard, k6 load tests & capacity planning
- **`feature/mobile-pwa-offline`**: Native FCM/APNs push + department topics, biometric unlock + Keychain/Keystore auto-lock, camera compression + GPS geofence + QR scanner, Dexie IndexedDB offline-first sync + Background Sync + exponential backoff + LWW/Manual Merge UI, deep/universal links + share target + shortcuts, One-Tap/Shake-to-SOS + explicit-consent live GPS sharing, and Fastlane + signed AAB/IPA CI release guide
- **`feature/integrations-hub`**: Chat-channel bots (Telegram/Slack/Teams/WhatsApp reusing RAG/LLM chatbot), Google/Outlook OAuth + per-user `.ics` calendar sync, Moodle/REST/CSV/SCIM 2.0 ERP/LMS connectors with scheduled sync & conflict reports, HMAC-SHA256 outbound webhooks with retry policy & test-fire, Public Developer API `/api/v1/*` with scoped keys, per-key rate limits, usage dashboard & OpenAPI JS/Python SDK snippets, and Email-to-Ticket inbound webhook/IMAP threading
- **`feature/iot-assets-floorplans`**: IoT sensor ingestion (HTTPS device API keys + MQTT bridge + time-series buckets + simulator CLI), threshold & Z-score anomaly deduplicated auto-ticketing, preventive maintenance work orders with photo+signature proof, spare-parts inventory & reorder alerts, upgraded `CampusMapView` (SVG/GeoJSON indoor floor plans, clickable rooms, marker clustering, live sensor overlays & QR "Report Here"), and asset lifecycle depreciation/TCO/replace-vs-repair
- **`feature/campus-services-suite`**: Unified Campus Services hub & cross-module search — Hostel (rooms, room changes, linked maintenance, Warden role, visitor log, night-out passes with parent alerts), Mess/Canteen (weekly menu, meal ratings, hygiene checklists, vendor trends), Transport (routes, live delays, linked incidents), Lost & Found (photo upload, AI visual matching, claim verification, auto-expiry), and Anti-Ragging/ICC/SC-ST Statutory Cells (committee role, encrypted cases, mandatory timelines, SHA-256 evidence vault, compliance reports)
- **`feature/security-privacy-compliance`**: WebAuthn/Passkeys (passwordless + 2FA), Fine-Grained Permission Matrix (7 migrated roles + Super Admin custom roles), tamper-evident SHA-256 audit hash chain, AES-256-GCM field-level encryption & key rotation, India DPDP Act / GDPR privacy (consents, data export, erasure workflow, retention purge), CAPTCHA/Turnstile, IP allow/deny CIDRs, impossible-travel alerts, HIBP k-anonymity breach check, CSP report-only review, STRIDE threat model & OWASP ASVS checklist
- **`feature/analytics-bi-suite`**: Interactive Recharts BI dashboard (MTTR/MTTA, backlog ageing, category/zone & hourly heatmaps, SLA funnel, escalation waterfall, dept & semester cohorts), seasonal volume forecasting & staffing recommendations, no-code Custom Report Builder (save/share/clone), weekly/monthly cron email reports, drill-down & snapshot exports, safe NL Query Plan AST, Prometheus `/metrics`, and Grafana dashboard JSON
- **`feature/feedback-impact-recognition`**: CSAT (1–5) + NPS (0–10) configurable category surveys & auto-reminders, windowed reopen + 1-tier auto-escalation, zero-login truly anonymous portal (HMAC CAPTCHA + SHA-256 token + AES-256-GCM contact), officer/department scorecards & monthly trends, opt-in badges/leaderboard/Campus Hero board & public "You said, we did" showcase
- **`feature/realtime-collaboration`**: Socket.IO JWT rooms + SSE fallback, live viewer presence, typing indicators, read receipts, edit/delete with history, @mentions, internal staff notes, slash canned responses, sanitized Markdown, emoji reactions, inline image attachments, HTTP 409 optimistic concurrency conflict resolution & ticket watchers
- **`feature/production-notifications`**: BullMQ + Redis queue with in-process fallback & Dead-Letter Queue (Admin Failed Jobs), SMTP/Twilio/MSG91/WhatsApp Cloud API/Web Push VAPID providers, per-user preferences & quiet hours, EN/KN/HI/TA template engine with live preview, officer/student digests, and delivery/open tracking
- **`feature/advanced-triage`**: Embedding Incident Clusters + bulk propagation, skill/shift/leave/capacity auto-assignment with "Why assigned", logistic-regression SLA breach prediction & At-Risk queue, 6-signal dynamic priority re-scoring, no-code IF-THEN triage rules + historical simulation, and model-evaluation endpoint
- **`feature/llm-rag-guardrails`**: Provider-agnostic LLM adapters (OpenAI/Claude/Gemini/Ollama), Atlas/local RAG pipeline, SSE streaming chatbot with citations & session memory, PII masking, prompt-injection guardrails & officer "Suggest Reply"
- **`feature/testing-strategy`**: Backend Vitest/Supertest/`mongodb-memory-server`, Frontend RTL, Playwright E2E + `axe-core`, seed-reset, 80% coverage & CI artifacts
- **`feature/backend-ts-migration`**: Full backend TypeScript migration (Phases 2–6: utilities, middleware, Zod schemas + `governanceSchemas.ts`, Mongoose 9 models, services, all 6 routes, `server.ts`, `allowJs: false`, & `.test.ts`)
- **`feature/backend-hardening`**: Zod validation, centralized errors, Pino logging, graceful shutdown, health probes, tooling & Phase 1 TypeScript setup
- **`feature/v4-ai-governance`**: v4.0.0 AI assistant, SOS, governance hub, 2FA/SSO & Docker/CI/CD
- **`feature/modular-architecture`**: Modularization of backend routes/services, frontend API/hooks/CSS, and localhost debugging tooling
- **`release/v5.0.0`**: Release stabilization branch for `v5.0.0` (alongside `release/v4.15.0`, `release/v4.14.0`, `release/v4.13.0`, `release/v4.12.0`, `release/v4.11.0`, `release/v4.10.0`, `release/v4.9.0`, `release/v4.8.0`, `release/v4.7.0`, `release/v4.6.0`, `release/v4.5.0`, `release/v4.4.0`, `release/v4.3.0`, `release/v4.2.0`, `release/v4.1.0`, `release/v4.0.0`, and `release/v3.3.0`)
- **Tags**: `v2.0.0`, `v3.0.0`, `v3.0.1`, `v3.1.0`, `v3.1.1`, `v3.2.0`, `v3.3.0`, `v3.3.1`, `v4.0.0`, `v4.0.1`, `v4.1.0`, `v4.2.0`, `v4.3.0`, `v4.3.1`, `v4.4.0`, `v4.4.1`, `v4.5.0`, `v4.6.0`, `v4.7.0`, `v4.8.0`, `v4.9.0`, `v4.10.0`, `v4.11.0`, `v4.12.0`, `v4.13.0`, `v4.14.0`, `v4.15.0`, `v5.0.0`

---

## 📄 License

MIT License — see [LICENSE](LICENSE) for full details.
