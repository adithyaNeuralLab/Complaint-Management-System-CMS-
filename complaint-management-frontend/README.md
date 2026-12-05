# Smart Complaint Management Frontend & Embedded Backend

React 19 + Vite 8 frontend and Express 5 + MongoDB backend (`backend/`) for the **Smart Complaint Management System & Campus Grievance Platform**.

For complete architecture, standalone Windows `.exe` installer instructions, RBAC accounts, security controls, and REST API reference, see the [root README](../README.md).

## Features Included in This Package
- **Views**: Records Table, Kanban Board, Calendar Monitor (Day/Week/Month), Interactive Campus Map, Analytics & PDF/Excel (`write-excel-file`) Reports, Bilingual Knowledge Base (EN/KN), AI Predictions, and Admin Console
- **Auth & Security**: JWT + rotating refresh tokens, 5-role demo switcher, anonymous reporting, QR ticket tracking, SSRF/upload/CSV-injection/XSS/NoSQL protections
- **PWA & i18n**: `public/manifest.webmanifest`, `public/sw.js`, and English / Kannada (`ಕನ್ನಡ`) translation dictionary (`src/i18n/translations.js`)

## Scripts

```bash
# Frontend
npm run dev       # Start Vite dev server
npm test          # Run frontend unit tests (tests/frontend-utils.test.js)
npm run lint      # Run Oxlint checks
npm run build     # Build production bundle to dist/
npm run preview   # Preview production build locally

# Backend (from ./backend)
npm run seed      # Seed RBAC accounts, config, KB & sample tickets
npm start         # Start Express API on port 5000
npm test          # Syntax-check all modules + run unit & live API security tests
```
