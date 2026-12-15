# Smart Complaint Management Frontend & Embedded Backend (v4.1.0)

React 19 + Vite 8 frontend and hardened Express 5 + MongoDB + incremental TypeScript backend (`backend/`) for the **Smart Complaint Management System & Campus Grievance Platform**.

For complete architecture, standalone Windows `.exe` installer instructions, RBAC accounts, security controls, and REST API reference, see the [root README](../README.md).

## Modular Structure & Local Debugging
- **Frontend Modules**: `src/services/apiClient.js`, `src/services/offlineQueue.js`, `src/hooks/useToasts.js`, `src/i18n/translations.js` (EN/KN/HI/TA), `src/utils/` (`exporters.js`, `localIntelligence.js`), `src/constants/` (`catalog.js`, `demoData.js`), `src/styles/`, and `src/components/` (`AccessibilityBar.jsx`, `ChatbotWidget.jsx`, `EmergencySosDialog.jsx`, `GovernanceHubView.jsx`, etc.)
- **Backend Modules**: `backend/config/db.js`, `backend/middleware/` (`requestLogger.js`, `validate.js`, `errorHandler.js`), `backend/schemas/` (Zod route schemas), `backend/models/`, `backend/services/` (`complaintHelpers.js`, `slaService.js`, `opsAndBackupService.js`), `backend/routes/` (`authRoutes.js`, `complaintRoutes.js`, `aiAndUploadRoutes.js`, `kbAndNotificationRoutes.js`, `adminRoutes.js`, `governanceRoutes.js`), and `backend/utils/` (`errors.js`, `logger.js`, `security.ts`, `nlpEngine.ts`, `aiAdvancedEngine.js`, `openapi.js`, `notifications.js`)
- **Environment & VS Code Debugging**: Copy `.env.example` / `backend/.env.example` as needed and use `.vscode/launch.json` to debug the Express API (`localhost:5000`), tests, or Vite Chrome (`localhost:5173`).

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
npm run dev       # Start Express API with tsx hot-watch on port 5000
npm run typecheck # Run TypeScript typecheck (tsc --noEmit)
npm run build     # Compile mixed TS/JS backend into dist/
npm start         # Start compiled Express API (node dist/server.js)
npm run test:unit # Run typecheck + unit & hardening tests (no MongoDB required)
npm test          # Run typecheck + all unit, hardening & live API security tests
```
