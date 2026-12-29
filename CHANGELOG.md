# Changelog

All notable changes to **Smart Complaint Management System (CMS) & Campus Governance Platform** are documented in this file. This project follows [Semantic Versioning](https://semver.org/) and [Conventional Commits](https://www.conventionalcommits.org/).

## [5.0.0] — 2026-12-29 (Grand Launch Release)
### Added
- **Cloud-Native Infrastructure & Deployment**:
  - Kubernetes manifests (`infra/k8s/manifests.yaml`) with HPA (2–12 pods), non-root securityContext, `/api/health/live` & `/api/health/ready` probes, TLS Ingress, daily cloud backup CronJob, and monthly restore-drill CronJob.
  - Production Helm chart (`infra/helm/campus-cms/`) with `values-staging.yaml`, `values-production.yaml`, and Canary/Blue-Green routing support.
  - Terraform AWS sample (`infra/terraform/`) provisioning KMS key, encrypted S3 media bucket with lifecycle transitions, and versioned backups bucket.
  - Staging & Production Canary (`10% -> 50% -> 100%`) / Blue-Green deployment + monthly restore-drill workflow (`.github/workflows/deploy-release.yml`).
- **Full-Stack SRE Observability**:
  - OpenTelemetry W3C distributed tracing middleware (`traceparent` + `X-Trace-Id`) and Sentry error capture (backend `backend/utils/observability.ts`, frontend `src/services/sentryClient.js`).
  - Log shipping configurations for Loki/Promtail (`monitoring/loki/promtail-config.yaml`) and ELK/Filebeat (`monitoring/elk/filebeat.yml`).
  - Prometheus SRE alert rules (`monitoring/prometheus/alert-rules.yml`) and Grafana SRE Observability Dashboard (`monitoring/grafana/campus-cms-sre-observability-dashboard.json`).
- **Supply-Chain Security**:
  - `.github/dependabot.yml` across root, frontend, backend, mobile-app, Docker, and GitHub Actions.
  - `.github/workflows/supply-chain-security.yml` adding CodeQL SAST, Trivy container scanning, CycloneDX SBOM generation (`sbom.cdx.json`), and keyless Cosign Docker image signing.
- **Self-Hosted Feature Flags & In-App What's New**:
  - MongoDB-backed `FeatureFlag` model, deterministic SHA-256 percentage rollout engine, role/tenant targeting, `/api/release/flags`, `/api/release/whats-new`, and `/api/release/observability/status` endpoints.
  - In-app `WhatsNewModal` with Admin live toggle controls.
- **UX Polish & 9-Language i18n (+ RTL Urdu)**:
  - Command Palette (`Ctrl+K` / `Cmd+K`), Keyboard Shortcuts Cheat-Sheet (`?`), Role-Based Guided Onboarding Tour (`G`), Empty-State SVG Illustrations, Skeleton Loaders, and Dark-Mode contrast refinements.
  - Expanded localization from 4 to **9 languages**: English (`en`), Kannada (`kn`), Hindi (`hi`), Tamil (`ta`), **Telugu (`te`)**, **Malayalam (`ml`)**, **Marathi (`mr`)**, **Bengali (`bn`)**, and **RTL Urdu (`ur`)** with automatic `document.documentElement.dir = "rtl"` switching and `npm run i18n:report` 100% coverage verification.
- **Documentation Site & Open-Source Governance**:
  - Complete VitePress documentation site (`docs-site/`) with Student/Coordinator/Admin guides, API guide, Mermaid architecture diagrams, SRE runbooks, and FAQ.
  - `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, GitHub Issue/PR templates, 5-minute demo script (`docs/v5-demo-script-and-screenshots.md`), and Day 1–15 regression checklist (`docs/v5-final-regression-checklist.md`).
- **Windows Installer Metadata**: Updated `installer/src/InstallerApp.cs`, `installer/src/LauncherApp.cs`, and `installer/README.md` to `v5.0.0`.

## [4.15.0] — Scale, Performance & Multi-Tenant Architecture
- Redis caching with invalidation + distributed rate limiting, cursor pagination + compound `IXSCAN` MongoDB indexes + typo-tolerant full-text search, Multi-Cloud Object Storage (Local/S3/MinIO/Azure) + ClamAV + lifecycle rules, route code-splitting + `VirtualizedList` + Lighthouse `>=90` CI budget, strict `tenant_id` multi-tenant isolation & onboarding wizard, and k6 load testing + capacity planning.

## [4.14.0] — Native Mobile Companion (Capacitor 6) & Offline-First Dexie PWA
- FCM/APNs push notifications + department topics, Face ID/Fingerprint biometric login, native camera compression + campus geofence GPS + QR scanner, Dexie IndexedDB offline queue with conflict merge UI & backoff, deep links/share-sheet/quick actions, Shake-to-SOS + consented live security location sharing, and Fastlane + signed AAB/IPA CI workflow.

## [4.13.0] — Enterprise Integrations & Public Developer API
- Telegram, Slack, Microsoft Teams & WhatsApp chat bots, Google/Outlook Calendar OAuth + ICS feeds, Moodle/REST/CSV/SCIM 2.0 ERP sync with conflict reporting, HMAC-SHA256 outbound webhooks, scoped Public Developer API (`/api/v1/*`) + JS/Python SDK snippets, and IMAP/webhook Email-to-Ticket threading.

## [4.12.0] — IoT Telemetry, Preventive Maintenance & Asset Lifecycle
- MQTT/HTTPS sensor ingestion API, deduplicated anomaly auto-ticketing, recurring preventive maintenance with photo + signature proof, spare-parts inventory & cost-per-ticket, SVG/GeoJSON indoor floor plans with clickable rooms & live sensor overlays, and asset depreciation/TCO replace-vs-repair advisor.

## [4.11.0] — Unified Campus Services Hub
- Hostel (rooms, visitors, night-out passes), Mess/Canteen (menus, meal ratings, hygiene checklists), Transport (routes, live delays, incidents), Lost & Found (AI photo matching, claims), and Anti-Ragging / ICC / SC-ST statutory confidential case vault.

## [4.10.0] — Enterprise Security, WebAuthn Passkeys & Privacy Compliance
- WebAuthn/Passkeys, Fine-Grained Permission Matrix, SHA-256 hash-chained tamper-evident audit logs, AES-256-GCM field-level encryption with key rotation, DPDP/GDPR consent/export/erasure/retention, CAPTCHA/IP rules/impossible-travel/HIBP checks, and STRIDE/ASVS docs.

## [4.9.0] — Enterprise Analytics Suite & Prometheus/Grafana
- MTTR/MTTA, backlog ageing, heatmaps, SLA funnel, escalation waterfall, cohort comparisons, seasonal volume forecasting, no-code Custom Report Builder, scheduled reports, safe NL-to-Analytics query planner, and `/metrics` Prometheus + Grafana dashboard.

## [4.8.0] — Citizen Feedback, Anonymous Mode & Campus Recognition
- CSAT + NPS surveys, N-day reopen workflow with auto-escalation, truly anonymous token-only complaints, officer/department scorecards, Campus Hero & badges, and public "You Said, We Did" page.

## [4.7.0] — Real-Time Collaboration (Socket.IO + SSE Fallback)
- Live ticket threads with typing indicators, presence, read receipts, edit history, `@mentions`, internal notes, `/closing` canned responses, sanitized Markdown, emoji reactions, optimistic concurrency locking, and ticket watchers.

## [4.6.0] — Production Notification Engine (BullMQ + Multilingual Templates)
- BullMQ/Redis + in-process fallback queue with DLQ & Failed Jobs UI, SMTP/Twilio/MSG91/WhatsApp/Web Push providers, user preferences & quiet hours, editable multilingual templates, daily/weekly digests, and delivery tracking logs.

## [4.5.0] — Advanced AI Triage & Incident Clustering
- Embedding-based Incident Clusters with master-ticket bulk propagation, skill/shift/workload auto-assignment with "Why Assigned" explanation, SLA-breach risk prediction, dynamic priority re-scoring, no-code IF-THEN Triage Rules with simulation, and precision/recall evaluation.

## [4.4.0] — Provider-Agnostic Multi-LLM & RAG Layer
- OpenAI, Anthropic Claude, Google Gemini & local Ollama adapters with fallback to local `nlpEngine`, RAG vector retrieval with source citations, SSE token streaming, PII masking, prompt-injection guardrails, and Officer "Suggest Reply".

## [4.3.0] — Comprehensive Automated Testing & Accessibility Suite
- Vitest + Supertest + mongodb-memory-server backend integration tests, React Testing Library frontend tests, Playwright E2E + axe-core accessibility suite, coverage thresholds in CI, and clean DB seed-reset script.

## [4.2.0] — Strict TypeScript Migration (`allowJs: false`) & Zod Hardening
- Full backend TypeScript migration, Zod validation across all routes, centralized custom errors, Pino structured JSON logging with `X-Request-Id` & PII redaction, graceful shutdown, `/api/health/live` & `/api/health/ready`, Oxlint/Prettier/Husky/commitlint.

## [4.0.0] — Campus Governance Platform Foundation
- 7-role RBAC, TOTP 2FA, SSO, NLP classifier, SOS SSE alerts, Governance Hub, working-day SLA engine, 4-language i18n, NAAC/NBA/IQAC exports, Docker, CI/CD, Capacitor wrapper, and standalone Windows `.exe` installer.
