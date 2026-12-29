# Campus CMS v5.0.0 — 5-Minute Live Demo Script & Screenshots Checklist

## 5-Minute Executive & Technical Demo Script

### Minute 0:00 – 0:45 | Launch, UX Polish & 9-Language (+ RTL Urdu) Experience
1. Open the dashboard (`http://localhost:5000` or Live Demo Mode).
2. Press **`Ctrl+K`** to open the **Command Palette**, search `"Campus Services"`, and show instant keyboard-first navigation.
3. Switch the header language selector to **اردو (RTL)** — highlight immediate `dir="rtl"` mirroring of headers, tables, and dialogs, then switch to **తెలుగు (TE)** or **English (EN)**.
4. Click **`v5.0 New`** to showcase the in-app **What's New** changelog and toggle a live **Feature Flag** as Administrator.
5. Press **`?`** to flash the Keyboard Shortcuts cheat-sheet and **`G`** for the Role-Based Guided Onboarding Tour.

### Minute 0:45 – 1:45 | Student Filing, Multi-LLM RAG & Offline PWA
1. Click **Submit Complaint** (`N`), show QR room pre-fill, AI category/severity suggestions, and **Truly Anonymous Mode**.
2. Open **ChatbotWidget** — ask a policy question and demonstrate RAG citations + token-by-token SSE streaming (with PII masking active).
3. Switch to **Mobile & Offline PWA Hub** — queue a draft offline in Dexie IndexedDB, show sync status & conflict merge UI, and highlight Geofence GPS & Shake-to-SOS.

### Minute 1:45 – 2:45 | Smart Triage, Real-Time Collaboration & Campus Services
1. Open **Smart Triage** — show an **Incident Cluster**, the **At-Risk SLA** badge, and the transparent **"Why Assigned"** workload breakdown.
2. Open a ticket's **Live Thread** — demonstrate Socket.IO presence, `@mentions`, internal staff note vs. public reply, `/closing` canned response, and **AI Suggest Reply**.
3. Open **Campus Services Hub** — briefly tour Hostel night-out pass, Mess ratings, Transport live delays, Lost & Found AI matching, and confidential Anti-Ragging/ICC case vault.

### Minute 2:45 – 3:45 | IoT Floor Plans, Analytics Suite & Enterprise Integrations
1. Open **Campus Map & IoT Hub** — click an indoor floor-plan room, view live sensor overlay + anomaly auto-ticket, and show PM checklist & asset TCO advisor.
2. Open **Analytics Suite** — show MTTR/MTTA heatmap, volume forecast with confidence bands, and Natural-Language query (`"Show hostel complaints last month by category"`).
3. Open **Integrations & API Hub** — highlight Telegram/Slack/Teams bots, HMAC webhook test-fire, and Public Developer API (`/api/v1/*`) SDK snippets.

### Minute 3:45 – 5:00 | Zero-Trust Security, Multi-Tenant Scale & Cloud-Native SRE
1. Open **Security & Privacy Hub** — verify SHA-256 tamper-evident audit hash chain, WebAuthn Passkeys, Fine-Grained RBAC Matrix, and DPDP/GDPR data export/erasure.
2. Open **Scale & Multi-Tenant Hub** — show Redis cache stats, cursor pagination, typo-tolerant global search, and Tenant Onboarding Wizard.
3. Conclude with **Kubernetes/Helm Canary CI**, **OpenTelemetry W3C `X-Trace-Id`**, **Grafana SRE Alerts**, and **Trivy + CycloneDX SBOM + Cosign** supply-chain verification.

---

## Screenshots & Media Capture List (For Docs / Marketplace / Release Assets)

1. `01-dashboard-command-palette.png` — Main workspace with `Ctrl+K` Command Palette open (Light & Dark mode).
2. `02-rtl-urdu-localization.png` — Full RTL Urdu (`dir="rtl"`) layout across header, KPI cards, and table.
3. `03-whats-new-and-feature-flags.png` — In-app `What's New · v5.0.0` modal with live Admin Feature Flag toggles.
4. `04-onboarding-tour-and-shortcuts.png` — Role-based Guided Onboarding Tour & `?` Keyboard Shortcuts cheat-sheet.
5. `05-ai-rag-chatbot-streaming.png` — RAG Chatbot response with KB/ticket citations and Officer `Suggest Reply`.
6. `06-smart-triage-clusters-sla-risk.png` — Incident Clusters, At-Risk SLA queue, and `Why Assigned` explanation.
7. `07-realtime-thread-collaboration.png` — Socket.IO Live Thread with presence, `@mentions`, internal notes & reactions.
8. `08-analytics-nl-query-forecast.png` — Analytics Suite with seasonal forecast bands and NL-to-Chart output.
9. `09-security-passkeys-audit-chain.png` — WebAuthn Passkeys, Fine-Grained RBAC Matrix, and verified Audit Hash Chain.
10. `10-campus-services-and-iot-floorplan.png` — Indoor SVG/GeoJSON floor plan with clickable rooms & live IoT sensors.
11. `11-integrations-and-mobile-pwa.png` — Integrations Hub (Bots/Webhooks/API) and Mobile Offline Dexie Sync Hub.
12. `12-grafana-sre-observability.png` — Imported Grafana SRE Dashboard (`campus-cms-sre-observability-dashboard.json`) showing latency, 5xx alerts, SLA sweeps & queue depth.
