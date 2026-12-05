# Smart Complaint Management Frontend & Embedded Backend

React 19 + Vite 8 frontend and Express 5 + MongoDB backend (`backend/`) for the **Smart Complaint Management System & Campus Grievance Platform (v3.0.0)**.

For complete architecture, RBAC accounts, SLA & AI documentation, and REST API reference, see the [root README](../README.md).

## Features Included in This Package
- **Views**: Records Table, Kanban Board, Calendar Monitor (Day/Week/Month), Interactive Campus Map, Analytics & PDF/Excel Reports, Bilingual Knowledge Base (EN/KN), AI Predictions, and Admin Console
- **Auth & Security**: JWT login/register, 5-role demo switcher, anonymous reporting, QR ticket tracking
- **PWA & i18n**: `public/manifest.webmanifest`, `public/sw.js`, and English / Kannada (`ಕನ್ನಡ`) translation dictionary (`src/i18n/translations.js`)

## Scripts

```bash
# Frontend
npm run dev       # Start Vite dev server
npm run build     # Build production bundle to dist/
npm run lint      # Run Oxlint checks
npm run preview   # Preview production build locally

# Backend (from ./backend)
npm run seed      # Seed RBAC accounts, config, KB & sample tickets
npm start         # Start Express API on port 5000
npm test          # Syntax-check all backend modules
```
