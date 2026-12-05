# Smart Complaint Management System (CMS)

A full-stack campus and student **Complaint Management System** built with **React 19 + Vite** on the frontend and **Node.js + Express 5 + MongoDB (Mongoose)** on the backend. Designed for fast triage, transparent status tracking, team accountability, and actionable analytics.

---

## ✨ Key Features

### User Experience & Accessibility
- **Adaptive Light / Dark / System Theme**: Honors OS `prefers-color-scheme` out of the box via CSS `color-scheme: light dark` and `light-dark()` tokens, plus an accessible Display Theme popover (`System`, `Light`, `Dark`) persisted without flash of unstyled content.
- **Multi-View Workspace**: Switch seamlessly between **Records Table**, **Kanban Workflow Board**, and **Analytics & Insights**.
- **Accessible Native Modals & Notifications**: Built with native `<dialog>` elements (`showModal()`, keyboard `Esc`, light dismiss, focus management) and non-intrusive `aria-live` toast notifications (no blocking browser `alert()`/`confirm()` dialogs).
- **Responsive Design**: Container-query-powered table collapses cleanly into stacked cards on narrow screens while keeping desktop headers sticky.

### Complaint Lifecycle & Operations
- **Create & Edit Complaints**: Submit new complaints with student details, student ID, campus email, location/room, category, priority radio group, and description with blur-then-input validation.
- **Smart Department Auto-Assignment**: Automatically routes complaints by category (`Hostel`, `Transport`, `Library`, `Canteen`, `Classroom`, `IT & Wi-Fi`, `Administration`, `Other`) with manual reassignment support.
- **Workflow Stages**: Track issues across `Pending`, `In Progress`, `Escalated`, and `Resolved` with custom resolution feedback notes.
- **Search, Multi-Filter & Natural Sorting**: Search across ID, student name, ID, location, assignee, and description; filter by status, priority, and category; sort any column naturally (`C001`..`C100`).
- **Bulk Actions**: Select multiple rows to batch-update statuses (`Start Progress`, `Escalate`, `Mark Resolved`) or bulk-delete with confirmation.
- **Detail Drawer, Comments & Audit Timeline**: Inspect full complaint metadata, post Staff/Admin/Student follow-up comments, rate resolved tickets (1–5 stars), and audit every chronological status/assignment change.
- **Data Export**: Export filtered complaint records to **CSV** or **JSON** with one click.
- **Offline Demo Mode**: If MongoDB is not running locally, launch **Demo Mode** directly from the status banner to explore every feature in browser memory.

---

## 🛠 Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, CSS Custom Properties (`light-dark()`, `@container`, `<dialog>`, Popover API), Oxlint |
| **Backend** | Node.js, Express 5, Mongoose 9, CORS |
| **Database** | MongoDB (`mongodb://localhost:27017/complaint_management` by default) |

---

## 📁 Project Structure

```text
complaint-management-system/
├── .gitignore
├── README.md
└── complaint-management-frontend/
    ├── index.html
    ├── package.json
    ├── vite.config.js
    ├── backend/
    │   ├── package.json
    │   ├── server.js          # Express REST API & Mongoose schema
    │   └── seed.js            # Sample campus complaint seeder
    └── src/
        ├── App.jsx            # Main application state & API orchestration
        ├── main.jsx           # Entry point
        ├── index.css          # Theme tokens & color-scheme rules
        ├── styles/
        │   └── app.css        # Responsive layout, dialogs, board & analytics styles
        ├── constants/
        │   └── complaints.js  # Categories, assignees, export helpers & demo dataset
        └── components/
            ├── AnalyticsPanel.jsx
            ├── ComplaintFormDialog.jsx
            ├── ComplaintTable.jsx
            ├── ConfirmDialog.jsx
            ├── DetailDialog.jsx
            ├── FilterToolbar.jsx
            ├── Icons.jsx
            ├── KanbanBoard.jsx
            ├── ModalDialog.jsx
            ├── ResolveDialog.jsx
            ├── StatsGrid.jsx
            ├── ThemeControl.jsx
            └── ToastContainer.jsx
```

---

## 🚀 Getting Started

### Prerequisites
- **Node.js** v18+ (tested on Node v22)
- **MongoDB** running locally on port `27017` (or a `MONGODB_URI` connection string)

### 1. Install Dependencies

```bash
# Frontend dependencies
cd complaint-management-frontend
npm install

# Backend dependencies
cd backend
npm install
```

### 2. Start MongoDB & (Optional) Seed Sample Data

```bash
# From complaint-management-frontend/backend
npm run seed
```

### 3. Run the Backend Server

```bash
# From complaint-management-frontend/backend
npm start
# Or with auto-reload:
npm run dev
```

The API listens on `http://localhost:5000` (configurable via `PORT` and `MONGODB_URI` environment variables).

### 4. Run the Frontend Dev Server

```bash
# From complaint-management-frontend
npm run dev
```

Open the URL printed by Vite (typically `http://localhost:5173`). You can optionally set `VITE_API_URL` if your backend runs on a different host/port.

---

## 📡 REST API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | API service metadata & DB status |
| `GET` | `/health` | Health check (`200 ok` / `503 degraded`) |
| `GET` | `/complaints` | List complaints (supports `status`, `priority`, `category`, `search`, `sortBy`, `order`) |
| `GET` | `/complaints/stats` | Aggregated counts, turnaround days & average rating |
| `POST` | `/complaints` | Create a new complaint (auto-generates `complaint_id` if omitted) |
| `PUT` / `PATCH` | `/complaints/:complaint_id` | Update complaint fields, status, assignment, feedback, or rating |
| `POST` | `/complaints/:complaint_id/comments` | Append a follow-up comment and audit entry |
| `POST` | `/complaints/bulk-status` | Update status for multiple `complaint_ids` |
| `POST` | `/complaints/bulk-delete` | Delete multiple `complaint_ids` |
| `DELETE` | `/complaints/:complaint_id` | Delete a single complaint |

---

## 🧪 Verification Scripts

```bash
# Lint frontend
cd complaint-management-frontend
npm run lint

# Build production bundle
npm run build

# Syntax-check backend
cd backend
npm test
```

---

## 📄 License

ISC License — see `package.json` for details.
