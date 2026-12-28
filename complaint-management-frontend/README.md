# Smart Complaint Management Frontend & Embedded Backend (v4.15.0)

React 19 + Vite 8 Code-Split, Virtualized Offline-First PWA (**Dexie IndexedDB + `React.lazy` + Rollup Manual Chunks + Lighthouse ≥90 Budget + Capacitor 6 Mobile Companion**) and **100% strict TypeScript (`allowJs: false`)** Express 5 + Mongoose 9 + MongoDB backend (`backend/`) for the **Smart Complaint Management System & Campus Grievance Platform**, featuring **Enterprise Scaling & True Multi-Tenant Isolation (Redis Caching & Distributed Rate Limiting, Cursor Pagination + Compound `IXSCAN` Indexes + Typo-Tolerant Global Search, Multi-Cloud Object Storage + Thumbnails + ClamAV + Lifecycle Rules, Super-Admin Tenant Onboarding & k6 Load Tests)**, **Native Mobile Push & Offline PWA**, **Enterprise Integrations**, **IoT Sensor Ingestion & Asset Lifecycle**, the **Unified Campus Services Suite**, **WebAuthn/Passkeys & Fine-Grained RBAC**, **Hash-Chain Audit & AES-256-GCM Rotation**, **India DPDP/GDPR Privacy**, an **Enterprise Analytics & BI Suite**, **CSAT/NPS & Anonymous Reporting**, **Real-Time Collaboration**, **Production Notifications**, **Advanced Smart Triage**, and a **provider-agnostic LLM/RAG/guardrails layer**.

For complete architecture, standalone Windows `.exe` installer instructions, RBAC accounts, security controls, testing strategy, and REST API reference, see the [root README](../README.md).

## Modular Structure & Local Debugging
- **Frontend Modules**: `src/services/apiClient.js` (including `chatbotStream` SSE & `suggestReply`), `src/services/offlineQueue.js`, `src/hooks/useToasts.js`, `src/i18n/translations.js` (EN/KN/HI/TA), `src/utils/` (`exporters.js`, `localIntelligence.js`), `src/constants/` (`catalog.js`, `demoData.js`), `src/styles/`, `src/components/` (`AccessibilityBar.jsx`, `AdminConsole.jsx` with Allow external AI & RAG re-index, `AuthDialog.jsx`, `ChatbotWidget.jsx` with SSE streaming & RAG citations, `ComplaintFormDialog.jsx`, `ComplaintTable.jsx`, `DetailDialog.jsx` with Officer Suggest Reply, `EmergencySosDialog.jsx`, `FilterToolbar.jsx`, `GovernanceHubView.jsx`, etc.), and `tests/components/` (Vitest + React Testing Library + jsdom)
- **Backend Modules (Strict TypeScript)**:
  - `backend/server.ts`, `backend/seed.ts`, `backend/seedData.ts`, `backend/scripts/seedReset.ts`, `backend/tsconfig.json` (`allowJs: false`), `backend/tsconfig.typecheck.json`, `backend/vitest.config.ts`
  - `backend/config/db.ts` (MongoDB lifecycle, `waitForDatabaseReady()`, `requireDatabase`)
  - `backend/middleware/` (`requestLogger.ts` with `Express.Request` augmentation, `validate.ts`, `errorHandler.ts`)
  - `backend/schemas/` (`authSchemas.ts`, `complaintSchemas.ts`, `aiAndUploadSchemas.ts`, `kbAndNotificationSchemas.ts`, `notificationSystemSchemas.ts`, `collabSchemas.ts`, `feedbackSchemas.ts`, `analyticsSchemas.ts`, `securityPrivacySchemas.ts`, `campusServicesSchemas.ts`, `iotAssetSchemas.ts`, `integrationsSchemas.ts`, `mobileSchemas.ts`, `scaleSchemas.ts`, `adminSchemas.ts`, `governanceSchemas.ts`, `triageSchemas.ts`)
  - `backend/models/` (`index.ts`, `campusServicesModels.ts`, `iotAssetModels.ts`, `integrationsModels.ts`, `mobileModels.ts` & `scaleTenantModels.ts` — typed Mongoose 9 schemas including `Tenant`, `StorageObjectRecord`, `StorageLifecycleRule`, tenant-first compound & full-text indexes, Mobile, Integrations, IoT, Campus Services, RBAC, DPDP/GDPR, and hash-chained `AuditLog`)
  - `backend/services/` (`complaintHelpers.ts`, `slaService.ts`, `opsAndBackupService.ts`, `llm/`, `rag/`, `triage/`, `notifications/`, `collab/`, `feedback/`, `analytics/`, `security/`, `campusServices/`, `iot/`, `integrations/`, `mobile/`, `scale/`)
  - `backend/routes/` (`authRoutes.ts`, `complaintRoutes.ts`, `aiAndUploadRoutes.ts`, `kbAndNotificationRoutes.ts`, `notificationSystemRoutes.ts`, `collabRoutes.ts`, `feedbackRoutes.ts`, `analyticsRoutes.ts`, `securityRoutes.ts`, `privacyRoutes.ts`, `campusServicesRoutes.ts`, `iotAssetRoutes.ts`, `integrationsRoutes.ts`, `publicV1Routes.ts`, `mobileRoutes.ts`, `scaleRoutes.ts`, `adminRoutes.ts`, `governanceRoutes.ts`, `triageRoutes.ts`)
  - `backend/utils/` (`errors.ts`, `logger.ts`, `security.ts`, `nlpEngine.ts`, `aiAdvancedEngine.ts`, `openapi.ts`, `notifications.ts`)
  - `backend/tests/` (`hardening.test.ts`, `v4-upgrades.test.ts`, `security-and-api.test.ts`, and `integration/*.test.ts`)
- **Environment & VS Code Debugging**: Copy `.env.example` / `backend/.env.example` as needed and use `.vscode/launch.json` to debug the TypeScript Express API (`localhost:5000` via `tsx`), tests, or Vite Chrome (`localhost:5173`).

## Scripts

```bash
# Frontend
npm run dev              # Start Vite dev server
npm run test:utils       # Run frontend utility unit tests (tests/frontend-utils.test.js)
npm run test:components  # Run React Testing Library component suite (Vitest + jsdom)
npm run test:coverage    # Run RTL component suite with 80% coverage threshold gate
npm test                 # Run test:utils + test:coverage
npm run lint             # Run Oxlint checks
npm run build            # Build production bundle to dist/
npm run preview          # Preview production build locally

# Backend (from ./backend)
npm run seed             # Seed RBAC accounts, config, KB & sample tickets (tsx seed.ts)
npm run seed:reset       # Wipe all collections and re-seed a clean database (tsx scripts/seedReset.ts)
npm run dev              # Start Express API with tsx watch (server.ts) on port 5000
npm run typecheck        # Strict TypeScript typecheck across source + scripts + tests
npm run build            # Compile strict TypeScript backend into dist/
npm start                # Start compiled Express API (node dist/server.js)
npm run test:unit        # Run typecheck + unit & hardening tests (no MongoDB required)
npm run test:integration # Run Vitest + Supertest + mongodb-memory-server integration tests
npm run test:coverage    # Run integration tests with 80% coverage threshold gate
npm test                 # Run typecheck + unit tests + integration tests with coverage gate
```
