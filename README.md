# Smart Complaint Management System (CMS) & Campus Grievance Platform

A comprehensive, intelligent, and scalable **Campus Grievance Redressal & Student Support Management Platform** built with **React 19 + Vite** on the frontend and **Node.js + Express 5 + MongoDB (Mongoose)** on the backend.

---

## ✨ Key Capabilities

### 1. Role-Based Access Control (RBAC) & Personalized Dashboards
- **5 Distinct Roles**: `Student`, `Faculty`, `Department Coordinator`, `HOD`, and `Administrator`.
- **JWT + Refresh Token Authentication**: Salted `crypto.scryptSync` password hashing, rate limiting, MongoDB/XSS input sanitization, account lockout after 5 failed attempts, and persistent security audit logs.
- **Personalized Scopes**: Switch between **My Dashboard**, **Department Queue**, and **Campus Overview** with role-tailored statistics and 1-click demo role switching (`Password@123`).

### 2. Intelligent Triage, NLP & AI Prediction
- **AI-Powered NLP Classification**: Automatically analyses complaint descriptions & locations to suggest category, department, assignee, urgency/severity/impact scores, and confidence percentage.
- **Urgency × Severity × Impact Matrix**: 3-axis scoring (`1–125`) for transparent priority tiering (`High`, `Medium`, `Low`).
- **Duplicate Complaint Detection**: Detects similar active tickets using token/bigram similarity and lets students click **Me Too (+1 Upvote)** instead of filing duplicates.
- **AI Campus Issue Prediction Module**: Analyses historical ticket velocity, escalations, SLA breaches, and zone clustering to flag emerging infrastructure, hostel, transport, classroom, and Wi-Fi risks (`Critical Risk`, `Rising Trend`, `Stable`).

### 3. SLA Management, Workflows & Privacy
- **SLA Deadlines & Automatic Overdue Sweeps**: Configurable resolution windows by priority (`High: 24h`, `Medium: 72h`, `Low: 120h`), live countdown badges, and automated 60-second overdue checks.
- **Approval & Reassignment Workflows**: Cross-department reassignment and HOD approval requests (`Pending HOD Approval`, `Approved`, `Rejected`).
- **Workload-Balanced Auto-Assignment**: Automatically routes new complaints to the available staff member with the lowest active ticket load.
- **Anonymous Grievance Submission**: Masks reporter name, ID, and email from department staff while issuing a private tracking token (`TRK-XXXXX`) and QR code.
- **Ticket Tracking & Scannable QR Codes**: Lookup any ticket by ID (`C001`) or tracking token (`TRK-8841A`) with scannable QR code deep-linking (`?ticket=C001`).
- **Reopen & Multi-Criteria Satisfaction Surveys**: Reporters can reopen resolved tickets with a reason or submit 4-dimension surveys (Overall, Speed, Quality, Courtesy).
- **Secure File Attachments**: Upload images, PDFs, videos, and documents (`multer` with MIME whitelist and 15 MB per-file limit).

### 4. Multi-Channel Notifications, Calendar, Campus Map & Knowledge Base
- **Real-Time Updates & Multi-Channel Dispatch**: Live dashboard synchronization via **Server-Sent Events (`/api/events`)** plus persistent notification logs across **In-App, Email, SMS, and WhatsApp** (webhook-ready for external SMTP/Twilio/WhatsApp gateways).
- **Calendar Complaint Monitor**: Interactive **Day, Week, and Month** views tracking submission dates and SLA deadlines.
- **Geographical Campus Map**: Interactive SVG campus zone heatmap (`Hostel Block B`, `Central Library`, `Academic Block A`, `Main Food Court`, `Transport Hub`, `IT & Network Center`, `Admin Block`, `Main Gate & Security`, `Sports Complex`).
- **Knowledge Base & Self-Service Deflection**: Bilingual searchable FAQs that suggest solutions live while typing a complaint.
- **Multilingual UI (English & ಕನ್ನಡ Kannada)** & **Progressive Web App (PWA)** support (`manifest.webmanifest`, service worker, browser push notifications).

### 5. Analytics, PDF/Excel Reporting & Admin Console
- **Executive Analytics & Exports**: Daily submission trends, category & status breakdowns, department performance & satisfaction, escalation rates, **PDF** (`jspdf` + `jspdf-autotable`), **Excel (`.xlsx`)** (`write-excel-file`), **CSV** (with formula-injection escaping), and **JSON** exports with date range & department filters.
- **Admin Console**: Configure SLA hours, notification channels, scheduled report cadence (`Run Report Now`), staff availability & roles, **Full JSON Backup & Restore**, **Complaint Archival** retention policies, **Campus ERP/SIS sync**, and **Security Audit Logs**.

---

## 📁 Project Architecture

```text
complaint-management-system/
├── .gitignore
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
    ├── index.html
    ├── package.json
    ├── README.md
    ├── vite.config.js
    ├── public/
    │   ├── favicon.svg
    │   ├── manifest.webmanifest          # PWA manifest
    │   └── sw.js                         # Service worker & push click handler
    ├── backend/
    │   ├── package.json
    │   ├── server.js                     # Express 5 REST API, SSE & SLA sweep
    │   ├── seed.js                       # Explicit database seeding CLI
    │   ├── seedData.js                   # Default RBAC users, config, KB & tickets
    │   ├── tests/security-and-api.test.js # Unit & live API security test suite
    │   ├── models/index.js               # Mongoose schemas (User, Complaint, KB, Logs, Config)
    │   └── utils/
    │       ├── security.js               # scrypt hashing, JWT, rate limiter, sanitizer
    │       ├── nlpEngine.js              # NLP classifier, duplicate matcher & AI predictor
    │       └── notifications.js          # SSE hub & Email/SMS/WhatsApp dispatcher
    └── src/
        ├── App.jsx                       # Main application & role-scoped workspace
        ├── main.jsx                      # Entry point & PWA service worker registration
        ├── index.css                     # Light/dark design tokens (color-scheme)
        ├── i18n/translations.js          # English & Kannada (ಕನ್ನಡ) dictionary
        ├── constants/complaints.js       # Categories, matrix, PDF/Excel/CSV exporters & demo data
        ├── tests/frontend-utils.test.js  # Frontend unit tests (CSV, NLP, i18n, SLA)
        ├── styles/app.css                # Responsive layouts, dialogs, map, calendar & charts
        └── components/
            ├── AdminConsole.jsx
            ├── AiPredictionPanel.jsx
            ├── AnalyticsPanel.jsx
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

### 3. Start Backend & Seed Database
The server automatically seeds default accounts, SLA rules, KB articles, and sample tickets when MongoDB is empty. You can also seed explicitly:
```bash
# From complaint-management-frontend/backend
npm run seed
npm start
```

### 4. Start Frontend
```bash
# From complaint-management-frontend
npm run dev
```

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

- **Auth**: `POST /api/auth/login`, `POST /api/auth/register`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`, `GET /api/auth/demo-accounts`
- **Complaints**: `GET /api/complaints`, `POST /api/complaints`, `PUT/PATCH /api/complaints/:id`, `DELETE /api/complaints/:id`, `GET /api/complaints/stats`, `GET /api/complaints/track/:ticketId`, `POST /api/complaints/check-duplicates`, `POST /api/complaints/:id/reopen`, `POST /api/complaints/:id/upvote`, `POST /api/complaints/:id/approval`, `POST /api/complaints/:id/survey`, `POST /api/complaints/:id/comments`, `POST /api/complaints/bulk-status`, `POST /api/complaints/bulk-delete`
- **AI & Uploads**: `POST /api/ai/classify`, `GET /api/ai/predictions`, `POST /api/upload`
- **Knowledge Base & Notifications**: `GET/POST /api/kb`, `POST /api/kb/:id/helpful`, `GET /api/notifications`, `POST /api/notifications/read-all`, `POST /api/notifications/test`, `GET /api/events` (SSE)
- **Admin**: `GET /api/config`, `PUT /api/admin/config`, `GET /api/admin/users`, `PATCH /api/admin/users/:id`, `GET /api/admin/audit-logs`, `POST /api/admin/reports/run`, `POST /api/admin/archive`, `GET /api/admin/backup`, `POST /api/admin/restore`, `POST /api/admin/erp-sync`

---

## 🔒 Security Hardening & Vulnerability Controls

- **Zero Known Dependency Vulnerabilities**: `npm audit` reports `0 vulnerabilities` on both frontend and backend (`xlsx` replaced with `write-excel-file`).
- **Authentication & Token Hygiene**: Salted `crypto.scryptSync` password hashing (`timingSafeEqual`), JWT access + rotating single-use refresh tokens, 5-attempt account lockout, and auto-generated CSPRNG secrets (`.jwt-secrets.json`, gitignored).
- **RBAC & PII Protection**: Server-enforced role checks (`Student`, `Faculty`, `Department Coordinator`, `HOD`, `Administrator`), strict comment author/role binding from JWT, survey ownership checks, redacted public SSE broadcasts, and redacted public `/api/config` responses.
- **Injection, SSRF & Upload Guards**: Prototype-pollution (`__proto__`, `constructor`, `prototype`), NoSQL `$`/`.`, and `<script>` sanitization; SSRF blocking (`isSafeExternalUrl`) for webhooks/ERP URLs; CSV formula-injection neutralization (`'`); extension + magic-byte verification on uploads with sandboxed `/uploads` CSP headers; strict CORS allowlist and security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`).

---

## 🧪 Testing & Verification

```bash
# Frontend unit tests, lint & production build
cd complaint-management-frontend
npm test
npm run lint
npm run build
npm audit

# Backend syntax checks, unit tests, live API security suite & audit
cd backend
npm test
npm audit
```

---

## 🌿 Branches & Release Tags

- **`main`**: Production-ready stable branch (includes source + `installer/` `.exe` package + security tests)
- **`develop`**: Active integration branch
- **Tags**: `v2.0.0`, `v3.0.0`, `v3.0.1`, `v3.1.0`, `v3.1.1`, `v3.2.0`

---

## 📄 License

ISC License — see `package.json` for details.
