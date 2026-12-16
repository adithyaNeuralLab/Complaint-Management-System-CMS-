# Smart Complaint Management System (CMS) & Campus Governance Platform (v4.3.0)

A comprehensive, intelligent, and scalable **AI-Driven Campus Governance, Infrastructure Monitoring, Student Support & Institutional Quality Management Platform** built with **React 19 + Vite 8**, **Node.js + Express 5 + Strict TypeScript (`allowJs: false`) + MongoDB (Mongoose 9)**, **Zod + Pino**, **Docker / GitHub Actions CI/CD**, **Capacitor Android/iOS Companion**, and a **Standalone Windows `.exe` Installer**.

---

## ✨ Key Capabilities

### 1. Role-Based Access Control (RBAC), 2FA, SSO & Session Security
- **7 Distinct Roles**: `Student`, `Parent / Guardian`, `Faculty`, `Department Coordinator`, `HOD`, `Administrator`, and `Super Administrator` (multi-campus).
- **2FA (RFC 6238 TOTP) & Backup Codes**: Built-in TOTP authenticator setup, verification, and single-use backup codes alongside `crypto.scryptSync` password hashing, rotating refresh tokens, and 5-attempt account lockout.
- **Google & Microsoft Institutional SSO**: Domain-verified institutional SSO sign-in (`POST /api/auth/sso`), plus **Session & Device Management** (`GET /api/auth/sessions`) with device labels and suspicious-login alerts.
- **Personalized Scopes**: Switch between **My Dashboard**, **Department Queue**, and **Campus Overview** with 1-click demo accounts (`Password@123`).

### 2. Generative AI Assistant, Sentiment, Voice & Visual Media Inspection
- **Generative AI Campus Assistant (`ChatbotWidget`)**: Natural-language conversation to file pre-classified complaints, check ticket statuses (`C001`), search FAQ fixes, or detect Emergency SOS intents.
- **AI Sentiment & Frustration Scoring**: Real-time emotion tone (`Distressed`, `Frustrated`, `Concerned`, `Neutral`, `Constructive`) and frustration score (`0–100%`).
- **Voice-to-Text Complaint Dictation & Voice Navigation**: Browser speech-to-text complaint input and hands-free accessibility voice navigation (`"open map"`, `"submit complaint"`, `"open SOS"`).
- **Image & Video AI Infrastructure Defect Scan**: Classifies uploaded visual evidence for *Water Leakage*, *Electrical Fault*, *Damaged Furniture*, *Garbage Accumulation*, *Sanitation Issue*, and *Network Hardware*, stamped with **SHA-256 checksums** & version history.
- **AI Executive Summaries & Recurring Root Causes**: One-click thread summaries for admins, duplicate **Me Too (+1)** deflection, predictive risk hotspots, and department workload forecasting.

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
- **4-Language Interface & Thread Translation**: Full UI localization & phrase translation across **English, ಕನ್ನಡ (Kannada), हिन्दी (Hindi), and தமிழ் (Tamil)**.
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
├── .github/workflows/ci-cd.yml           # CI/CD: lint, TS build, unit/API tests, Docker verify
├── .husky/
│   ├── pre-commit                        # Runs lint, backend typecheck & unit tests
│   └── commit-msg                        # Enforces Conventional Commits via commitlint
├── .oxlintrc.json                        # Root Oxlint rules (no-console, TS/Node/Unicorn)
├── .prettierrc.json                      # Shared Prettier formatting rules
├── commitlint.config.cjs                 # Commitlint Conventional Commits config
├── Dockerfile                            # 3-stage build (Vite UI + Backend TS + Alpine runtime)
├── docker-compose.yml                    # MongoDB 8 + Campus CMS with readiness healthchecks
├── package.json                          # Root workspace scripts (dev, test, lint, format, build)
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
    ├── public/
    │   ├── favicon.svg
    │   ├── manifest.webmanifest          # PWA manifest
    │   └── sw.js                         # Service worker & push click handler
    ├── backend/
    │   ├── .env.example
    │   ├── package.json
    │   ├── tsconfig.json                 # Strict TypeScript build config (allowJs: false -> dist/)
    │   ├── tsconfig.typecheck.json       # Full typecheck config including tests/**/*.ts
    │   ├── server.ts                     # Express 5 app, health probes & graceful shutdown
    │   ├── seed.ts                       # Explicit database seeding CLI
    │   ├── seedData.ts                   # Default RBAC users, config, KB & tickets
    │   ├── config/db.ts                  # MongoDB connection, disconnect & requireDatabase
    │   ├── middleware/
    │   │   ├── requestLogger.ts          # Express.Request augmentation, X-Request-Id & Pino HTTP log
    │   │   ├── validate.ts               # Express 5-safe typed Zod validation middleware
    │   │   └── errorHandler.ts           # Centralized error & 404 normalization middleware
    │   ├── schemas/
    │   │   ├── authSchemas.ts            # Zod schemas & DTOs for /api/auth/*
    │   │   ├── complaintSchemas.ts       # Zod schemas & DTOs for /api/complaints/*
    │   │   ├── aiAndUploadSchemas.ts     # Zod schemas & DTOs for /api/ai/* & /api/upload
    │   │   ├── kbAndNotificationSchemas.ts # Zod schemas & DTOs for /api/kb* & /api/notifications*
    │   │   ├── adminSchemas.ts           # Zod schemas & DTOs for /api/admin/* & SSRF URL checks
    │   │   └── governanceSchemas.ts      # Zod schemas & DTOs for SOS, parent, assets, budgets & DR
    │   ├── models/index.ts               # Typed Mongoose 9 schemas & HydratedDocument interfaces
    │   ├── services/
    │   │   ├── complaintHelpers.ts       # Redaction, sorting, ID gen, load balancer, audit
    │   │   ├── slaService.ts             # Working-day SLA sweep, escalation & scheduler stop
    │   │   └── opsAndBackupService.ts    # Real-time ops metrics, NAAC/NBA/IQAC & DR snapshots
    │   ├── routes/
    │   │   ├── authRoutes.ts             # /api/auth/* (JWT, 2FA, SSO, sessions, lockout)
    │   │   ├── complaintRoutes.ts        # /api/complaints/* & /complaints/* CRUD + workflows
    │   │   ├── aiAndUploadRoutes.ts      # /api/ai/* & /api/upload (multer + magic bytes)
    │   │   ├── kbAndNotificationRoutes.ts # /api/kb*, /api/notifications*, /api/events (SSE)
    │   │   ├── adminRoutes.ts            # /api/config & /api/admin/* (backup, archive, ERP)
    │   │   └── governanceRoutes.ts       # SOS, bulletin, parent portal, polls, assets, budgets
    │   ├── tests/
    │   │   ├── hardening.test.ts         # Errors, Zod (all 6 modules), Pino, probes & shutdown tests
    │   │   ├── v4-upgrades.test.ts       # TOTP, AI, SLA working-day, DR & OpenAPI unit tests
    │   │   └── security-and-api.test.ts  # Live API RBAC, PII, SSRF, upload & contract tests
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
| **Frontend** | React 19, Vite 8, CSS Custom Properties (`light-dark()`, `@container`, `<dialog>`, Popover API), `jspdf`, `jspdf-autotable`, `write-excel-file`, `qrcode` |
| **Backend** | Node.js 22, Express 5, Mongoose 9, **Strict TypeScript (`allowJs: false` + `tsx`)**, **Zod**, **Pino**, `jsonwebtoken`, `multer`, Server-Sent Events (SSE), built-in `crypto.scryptSync` |
| **Tooling & QA** | Oxlint, Prettier, Husky, Commitlint (Conventional Commits), `node:test`, Docker multi-stage builds, GitHub Actions CI/CD |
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
npm run build:backend   # Compile strict backend TypeScript -> backend/dist/
npm run seed            # Optional explicit database seeding
npm run test:unit       # Run frontend & backend unit tests (no MongoDB required)
npm test                # Run full frontend & backend test suites (requires MongoDB)
```
VS Code debugging is pre-configured in [complaint-management-frontend/.vscode/launch.json](complaint-management-frontend/.vscode/launch.json) for attaching breakpoints to the Express API, security tests, frontend tests, and Chrome.

### Demo Accounts (Password: `Password@123`)
| Role | Email |
| :--- | :--- |
| **Student** | `student@campus.edu` |
| **Faculty** | `faculty@campus.edu` |
| **Department Coordinator** | `coord@campus.edu` / `itcoord@campus.edu` |
| **HOD** | `hod@campus.edu` |
| **Administrator** | `admin@campus.edu` |

> **Offline Preview**: If MongoDB is not running locally, click **Launch Demo Mode** on the status banner to explore every UI/UX workflow in browser memory.

---

## 📡 API Endpoints Overview

- **Health Probes & Docs**: `GET /api/health/live`, `GET /api/health/ready`, `GET /health`, `GET /api/info`, `GET /api/docs` (Swagger UI), `GET /api/docs/openapi.json`
- **Auth, 2FA, SSO & Sessions**: `POST /api/auth/login`, `POST /api/auth/register`, `POST /api/auth/sso`, `POST /api/auth/2fa/setup`, `POST /api/auth/2fa/verify`, `POST /api/auth/2fa/disable`, `GET /api/auth/sessions`, `DELETE /api/auth/sessions/:sessionId`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Complaints & Workflows**: `GET/POST /api/complaints`, `PUT/PATCH/DELETE /api/complaints/:id`, `GET /api/complaints/stats`, `GET /api/complaints/track/:ticketId`, `POST /api/complaints/check-duplicates`, `POST /api/complaints/:id/subtasks`, `PATCH /api/complaints/:id/subtasks/:subId`, `POST /api/complaints/:id/esign`, `POST /api/complaints/:id/evidence`, `POST /api/complaints/:id/ai-summary`, `POST /api/complaints/:id/parent-consent`
- **SOS, Governance & Compliance**: `POST /api/sos`, `GET /api/public/bulletin`, `GET /api/parent/track`, `GET/POST/PATCH /api/appointments`, `GET/POST /api/polls`, `POST /api/polls/:id/vote`, `GET/POST/PATCH /api/assets`, `GET/POST /api/budgets`, `GET/POST /api/campuses`, `GET /api/compliance/report`, `GET /api/analytics/evaluation`
- **AI & Uploads**: `POST /api/ai/classify`, `POST /api/ai/sentiment`, `POST /api/ai/inspect-media`, `POST /api/ai/translate`, `POST /api/ai/chatbot`, `GET /api/ai/predictions`, `POST /api/upload`
- **Knowledge Base & Notifications**: `GET/POST /api/kb`, `POST /api/kb/:id/helpful`, `GET /api/notifications`, `POST /api/notifications/read-all`, `POST /api/notifications/test`, `GET /api/events` (SSE)
- **Admin, Ops & DR**: `GET /api/config`, `PUT /api/admin/config`, `GET /api/admin/users`, `PATCH /api/admin/users/:id`, `GET /api/admin/audit-logs`, `POST /api/admin/reports/run`, `POST /api/admin/archive`, `GET /api/ops/metrics`, `GET /api/ops/backup`, `POST /api/ops/restore`, `POST /api/admin/erp-sync`

---

## 🔒 Security Hardening & Vulnerability Controls

- **Zero Known Dependency Vulnerabilities**: `npm audit` reports `0 vulnerabilities` across root, frontend, and backend (`xlsx` replaced with `write-excel-file`).
- **Schema Validation & Consistent Error Hygiene**: Strict Zod validation across core routes, centralized error handler (suppressing stack traces in production), and sensitive-field redaction in Pino logs.
- **Authentication & Token Hygiene**: Salted `crypto.scryptSync` password hashing (`timingSafeEqual`), JWT access + rotating single-use refresh tokens, 5-attempt account lockout, and auto-generated CSPRNG secrets (`.jwt-secrets.json`, gitignored).
- **RBAC & PII Protection**: Server-enforced role checks (`Student`, `Faculty`, `Department Coordinator`, `HOD`, `Administrator`, `Super Administrator`), strict comment author/role binding from JWT, survey ownership checks, redacted public SSE broadcasts, and redacted public `/api/config` responses.
- **Injection, SSRF & Upload Guards**: Prototype-pollution (`__proto__`, `constructor`, `prototype`), NoSQL `$`/`.`, and `<script>` sanitization; SSRF blocking (`isSafeExternalUrl`) for webhooks/ERP URLs; CSV formula-injection neutralization (`'`); extension + magic-byte verification on uploads with sandboxed `/uploads` CSP headers; strict CORS allowlist and security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`).

---

## 🧪 Testing Strategy & Verification (v4.3.0)

- **Backend Integration (`Vitest` + `Supertest` + `mongodb-memory-server`)**: Isolated in-memory MongoDB suites in `backend/tests/integration/` covering Auth (login, 5-attempt lockout, refresh rotation, TOTP 2FA, SSO, sessions), Complaints (CRUD, confidential visibility, SLA escalation, duplicates, workflows), SOS & Governance (polls, appointments, assets, budgets, parent portal, AI, uploads, KB, admin, ops), and a full RBAC denial matrix (`401`/`403`).
- **Frontend Component Tests (`Vitest` + `React Testing Library` + `jsdom`)**: Suites in `complaint-management-frontend/tests/components/` testing `ComplaintFormDialog`, `ComplaintTable`, `AuthDialog`, `ChatbotWidget`, `FilterToolbar`, and `offlineQueue` + i18n.
- **E2E & Accessibility (`Playwright` + `@axe-core/playwright`)**: Golden-path browser tests in `e2e/golden-paths.spec.ts` (student submit → coordinator assign/resolve → student rate, SOS flow, parent consent portal, offline draft sync, EN/KN/HI/TA switching, font/contrast toggles) and WCAG 2.1 A/AA automated audits in `e2e/accessibility.spec.ts`.
- **Deterministic DB Reset & 80% Coverage Gate**: `npm run seed:reset` wipes and re-seeds all collections before tests; CI enforces **80% line coverage** on both backend and frontend and uploads coverage reports + Playwright HTML reports & traces as GitHub Actions artifacts.

```bash
# Run lint, format check, typecheck, coverage-gated tests & full build
npm run lint
npm run format:check
npm run typecheck:backend
npm run seed:reset            # Wipe & re-seed MongoDB cleanly
npm run test:frontend         # Frontend utils + RTL component tests (80% coverage gate)
npm run test:backend          # Backend unit + Supertest/mongodb-memory-server tests (80% coverage gate)
npm run build                 # Compile backend TS & frontend production bundle
npm run test:e2e              # Playwright golden paths + axe-core WCAG 2.1 AA audits

# Run dependency vulnerability audits
npm audit
npm --prefix complaint-management-frontend audit
npm --prefix complaint-management-frontend/backend audit
```

---

## 🌿 Branches & Release Tags

- **Repository**: https://github.com/adithyaNeuralLab/Complaint-Management-System-CMS-.git
- **`main`**: Production-ready stable branch (`v4.3.0` full testing strategy, strict TypeScript backend, hardened API, modular source, Docker/CI/CD, `mobile-app/`, & `installer/`)
- **`develop`**: Active integration branch
- **`feature/testing-strategy`**: Backend Vitest/Supertest/`mongodb-memory-server`, Frontend RTL, Playwright E2E + `axe-core`, seed-reset, 80% coverage & CI artifacts
- **`feature/backend-ts-migration`**: Full backend TypeScript migration (Phases 2–6: utilities, middleware, Zod schemas + `governanceSchemas.ts`, Mongoose 9 models, services, all 6 routes, `server.ts`, `allowJs: false`, & `.test.ts`)
- **`feature/backend-hardening`**: Zod validation, centralized errors, Pino logging, graceful shutdown, health probes, tooling & Phase 1 TypeScript setup
- **`feature/v4-ai-governance`**: v4.0.0 AI assistant, SOS, governance hub, 2FA/SSO & Docker/CI/CD
- **`feature/modular-architecture`**: Modularization of backend routes/services, frontend API/hooks/CSS, and localhost debugging tooling
- **`release/v4.3.0`**: Release stabilization branch for `v4.3.0` (alongside `release/v4.2.0`, `release/v4.1.0`, `release/v4.0.0`, and `release/v3.3.0`)
- **Tags**: `v2.0.0`, `v3.0.0`, `v3.0.1`, `v3.1.0`, `v3.1.1`, `v3.2.0`, `v3.3.0`, `v3.3.1`, `v4.0.0`, `v4.0.1`, `v4.1.0`, `v4.2.0`, `v4.3.0`

---

## 📄 License

MIT License — see [LICENSE](LICENSE) for full details.
