# Smart Complaint Management System (CMS) & Campus Governance Platform (v4.0.0)

A comprehensive, intelligent, and scalable **AI-Driven Campus Governance, Infrastructure Monitoring, Student Support & Institutional Quality Management Platform** built with **React 19 + Vite**, **Node.js + Express 5 + MongoDB (Mongoose)**, **Docker / GitHub Actions CI/CD**, **Capacitor Android/iOS Companion**, and a **Standalone Windows `.exe` Installer**.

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

### 5. DevOps, OpenAPI Docs, Monitoring, DR Snapshot & Mobile Companion
- **Real-Time Ops Telemetry & SHA-256 Disaster Recovery**: Live uptime, request latency, memory RSS, error tracking (`GET /api/ops/metrics`), and integrity-verified backup/restore (`GET /api/ops/backup`).
- **Swagger / OpenAPI 3.0.3 Reference**: Interactive API explorer at `GET /api/docs` and spec at `GET /api/docs/openapi.json`.
- **Docker, GitHub Actions CI/CD & Mobile Companion**: Production multi-stage `Dockerfile`, `docker-compose.yml`, `.github/workflows/ci-cd.yml`, and Capacitor **Android & iOS** wrapper in `mobile-app/`.

---

## 📁 Project Architecture

```text
complaint-management-system/
├── .gitignore
├── package.json                          # Root workspace scripts (dev, test, lint, build)
├── start-local.ps1                       # One-command localhost launcher (API :5000 + UI :5173)
├── README.md
├── installer/                            # Standalone Windows .exe installer package
│   ├── Campus-CMS-Setup.exe              # Self-contained GUI Setup Wizard (~34.9 MB)
│   ├── Campus-CMS.exe                    # Standalone Desktop Launcher & Control Center
│   ├── README.md                         # Standalone installer & silent deploy guide
│   └── src/                              # C# WinForms sources & reproducible build script
│       ├── InstallerApp.cs
│       ├── LauncherApp.cs
│       ├── UninstallerApp.cs
│       └── build-installer.ps1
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
    │   ├── server.js                     # Express 5 app bootstrapper (~155 lines)
    │   ├── seed.js                       # Explicit database seeding CLI
    │   ├── seedData.js                   # Default RBAC users, config, KB & tickets
    │   ├── config/db.js                  # MongoDB connection, requireDatabase & config
    │   ├── models/index.js               # Mongoose schemas (User, Complaint, KB, Logs, Config)
    │   ├── services/
    │   │   ├── complaintHelpers.js       # Redaction, sorting, ID gen, load balancer, audit
    │   │   └── slaService.js             # Periodic SLA overdue sweep & reminders
    │   ├── routes/
    │   │   ├── authRoutes.js             # /api/auth/* (JWT, refresh rotation, lockout)
    │   │   ├── complaintRoutes.js        # /api/complaints/* & /complaints/* CRUD + workflows
    │   │   ├── aiAndUploadRoutes.js      # /api/ai/* & /api/upload (multer + magic bytes)
    │   │   ├── kbAndNotificationRoutes.js # /api/kb*, /api/notifications*, /api/events (SSE)
    │   │   └── adminRoutes.js            # /api/config & /api/admin/* (backup, archive, ERP)
    │   ├── tests/security-and-api.test.js # Unit & live API security test suite
    │   └── utils/
    │       ├── security.js               # scrypt hashing, JWT, rate limiter, sanitizer, SSRF
    │       ├── nlpEngine.js              # NLP classifier, duplicate matcher & AI predictor
    │       └── notifications.js          # SSE hub & Email/SMS/WhatsApp dispatcher
    └── src/
        ├── App.jsx                       # Modular top-level workspace orchestrator
        ├── main.jsx                      # Entry point & PWA service worker registration
        ├── index.css                     # Light/dark design tokens (color-scheme)
        ├── i18n/translations.js          # English & Kannada (ಕನ್ನಡ) dictionary
        ├── services/apiClient.js         # Centralized REST API client modules
        ├── hooks/useToasts.js            # Toast notification state hook
        ├── utils/
        │   ├── exporters.js              # CSV (formula-safe), JSON, PDF & Excel exporters
        │   └── localIntelligence.js      # Offline NLP, duplicate check, SLA & prediction helpers
        ├── constants/
        │   ├── catalog.js                # Categories, roles, zones, departments & assignees
        │   ├── demoData.js               # Demo accounts, config, KB & sample complaints
        │   └── complaints.js             # Barrel export for constants & helpers
        ├── tests/frontend-utils.test.js  # Frontend unit tests (CSV, NLP, i18n, SLA)
        ├── styles/
        │   ├── app.css                   # Modular CSS entry point
        │   ├── layout.css                # Shell, header, KPI cards, toolbars & buttons
        │   ├── table-board.css           # Responsive table, badges & Kanban board
        │   ├── dialogs.css               # Native <dialog> modals, detail drawer, survey & toasts
        │   └── views.css                 # Calendar, campus map, KB, AI predictor & admin
        └── components/
            ├── AdminConsole.jsx
            ├── AiPredictionPanel.jsx
            ├── AnalyticsPanel.jsx
            ├── AppHeader.jsx
            ├── AuthDialog.jsx
            ├── CalendarView.jsx
            ├── CampusMapView.jsx
            ├── ComplaintFormDialog.jsx
            ├── ComplaintTable.jsx
            ├── ConfirmDialog.jsx
            ├── DetailDialog.jsx
            ├── FilterToolbar.jsx
            ├── Icons.jsx
            ├── KanbanBoard.jsx
            ├── KnowledgeBaseView.jsx
            ├── ModalDialog.jsx
            ├── NotificationCenter.jsx
            ├── QrCodeBadge.jsx
            ├── ResolveDialog.jsx
            ├── StatsGrid.jsx
            ├── ThemeControl.jsx
            ├── TicketTrackerDialog.jsx
            └── ToastContainer.jsx
```

---

## 🛠 Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, CSS Custom Properties (`light-dark()`, `@container`, `<dialog>`, Popover API), `jspdf`, `jspdf-autotable`, `write-excel-file`, `qrcode`, Oxlint |
| **Backend** | Node.js, Express 5, Mongoose 9, `jsonwebtoken`, `multer`, Server-Sent Events (SSE), built-in `crypto.scryptSync` |
| **Database** | MongoDB (`mongodb://localhost:27017/complaint_management` by default) |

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
- **Node.js** v18+ (tested on Node v22)
- **MongoDB** running locally on port `27017` (or set `MONGODB_URI`)

### 1. Install Dependencies
```bash
cd complaint-management-frontend
npm install

cd backend
npm install
```

### 2. Environment Variables (Optional)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `5000` | Express server port |
| `MONGODB_URI` | `mongodb://localhost:27017/complaint_management` | MongoDB connection string |
| `JWT_SECRET` | auto-generated (`.jwt-secrets.json`) | Secret key for signing JWT access tokens (48-byte CSPRNG if env unset) |
| `JWT_REFRESH_SECRET` | auto-generated (`.jwt-secrets.json`) | Secret key for signing rotating JWT refresh tokens |
| `CORS_ORIGINS` | `localhost` origins | Comma-separated allowed CORS origins |
| `EMAIL_WEBHOOK_URL` | `""` | Optional HTTP webhook for live Email delivery |
| `SMS_WEBHOOK_URL` | `""` | Optional HTTP webhook for live SMS delivery |
| `WHATSAPP_WEBHOOK_URL` | `""` | Optional HTTP webhook for live WhatsApp delivery |
| `VITE_API_URL` | `http://localhost:5000` | Frontend API base URL |

### 3. Quick Start on Localhost (One Command)
From the repository root:
```powershell
# Launches Express Backend (http://localhost:5000) + Vite Frontend (http://localhost:5173)
powershell -ExecutionPolicy Bypass -File .\start-local.ps1
```
Or run backend and frontend separately using root `package.json` scripts:
```bash
npm run dev:backend     # Express API with auto-watch on http://localhost:5000
npm run dev:frontend    # Vite React dev server on http://localhost:5173
npm run seed            # Optional explicit database seeding
npm test                # Run both frontend & backend test suites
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

- **Health & Docs**: `GET /health`, `GET /api/info`, `GET /api/docs` (Swagger UI), `GET /api/docs/openapi.json`
- **Auth, 2FA, SSO & Sessions**: `POST /api/auth/login`, `POST /api/auth/register`, `POST /api/auth/sso`, `POST /api/auth/2fa/setup`, `POST /api/auth/2fa/verify`, `POST /api/auth/2fa/disable`, `GET /api/auth/sessions`, `DELETE /api/auth/sessions/:sessionId`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Complaints & Workflows**: `GET/POST /api/complaints`, `PUT/PATCH/DELETE /api/complaints/:id`, `GET /api/complaints/stats`, `GET /api/complaints/track/:ticketId`, `POST /api/complaints/check-duplicates`, `POST /api/complaints/:id/subtasks`, `PATCH /api/complaints/:id/subtasks/:subId`, `POST /api/complaints/:id/esign`, `POST /api/complaints/:id/evidence`, `POST /api/complaints/:id/ai-summary`, `POST /api/complaints/:id/parent-consent`
- **SOS, Governance & Compliance**: `POST /api/sos`, `GET /api/public/bulletin`, `GET /api/parent/track`, `GET/POST/PATCH /api/appointments`, `GET/POST /api/polls`, `POST /api/polls/:id/vote`, `GET/POST/PATCH /api/assets`, `GET/POST /api/budgets`, `GET/POST /api/campuses`, `GET /api/compliance/report`, `GET /api/analytics/evaluation`
- **AI & Uploads**: `POST /api/ai/classify`, `POST /api/ai/sentiment`, `POST /api/ai/inspect-media`, `POST /api/ai/translate`, `POST /api/ai/chatbot`, `GET /api/ai/predictions`, `POST /api/upload`
- **Knowledge Base & Notifications**: `GET/POST /api/kb`, `POST /api/kb/:id/helpful`, `GET /api/notifications`, `POST /api/notifications/read-all`, `POST /api/notifications/test`, `GET /api/events` (SSE)
- **Admin, Ops & DR**: `GET /api/config`, `PUT /api/admin/config`, `GET /api/admin/users`, `PATCH /api/admin/users/:id`, `GET /api/admin/audit-logs`, `POST /api/admin/reports/run`, `POST /api/admin/archive`, `GET /api/ops/metrics`, `GET /api/ops/backup`, `POST /api/ops/restore`, `POST /api/admin/erp-sync`

---

## 🔒 Security Hardening & Vulnerability Controls

- **Zero Known Dependency Vulnerabilities**: `npm audit` reports `0 vulnerabilities` on both frontend and backend (`xlsx` replaced with `write-excel-file`).
- **Authentication & Token Hygiene**: Salted `crypto.scryptSync` password hashing (`timingSafeEqual`), JWT access + rotating single-use refresh tokens, 5-attempt account lockout, and auto-generated CSPRNG secrets (`.jwt-secrets.json`, gitignored).
- **RBAC & PII Protection**: Server-enforced role checks (`Student`, `Faculty`, `Department Coordinator`, `HOD`, `Administrator`), strict comment author/role binding from JWT, survey ownership checks, redacted public SSE broadcasts, and redacted public `/api/config` responses.
- **Injection, SSRF & Upload Guards**: Prototype-pollution (`__proto__`, `constructor`, `prototype`), NoSQL `$`/`.`, and `<script>` sanitization; SSRF blocking (`isSafeExternalUrl`) for webhooks/ERP URLs; CSV formula-injection neutralization (`'`); extension + magic-byte verification on uploads with sandboxed `/uploads` CSP headers; strict CORS allowlist and security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`).

---

## 🧪 Testing & Verification

```bash
# Run all tests, lint & build from repository root
npm test
npm run lint
npm run build

# Run dependency vulnerability audits
npm --prefix complaint-management-frontend audit
npm --prefix complaint-management-frontend/backend audit
```

---

## 🌿 Branches & Release Tags

- **Repository**: https://github.com/adithyaNeuralLab/Complaint-Management-System-CMS-.git
- **`main`**: Production-ready stable branch (v4.0.0 modular source, Docker/CI/CD, `mobile-app/`, & rebuilt `installer/` `.exe` package)
- **`develop`**: Active integration branch
- **`feature/modular-architecture`**: Modularization of backend routes/services, frontend API/hooks/CSS, and localhost debugging tooling
- **`release/v4.0.0`**: Release stabilization branch for `v4.0.0` (alongside `release/v3.3.0`)
- **Tags**: `v2.0.0`, `v3.0.0`, `v3.0.1`, `v3.1.0`, `v3.1.1`, `v3.2.0`, `v3.3.0`, `v3.3.1`, `v4.0.0`

---

## 📄 License

MIT License — see [LICENSE](LICENSE) for full details.
