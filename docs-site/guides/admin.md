# Administrator & SRE Operations Guide

## 1. Security, RBAC & Privacy Compliance
- **Fine-Grained RBAC Matrix**: Customize per-permission toggles (`complaint.reassign`, `report.export`, `budget.sign`) and create custom roles without breaking the 7 built-in roles.
- **WebAuthn Passkeys & 2FA**: Enforce hardware/platform passkeys, TOTP 2FA, IP allow/deny lists, impossible-travel alerts, and HIBP k-anonymity password breach checks.
- **Tamper-Evident Audit Log**: Verify SHA-256 hash-chain continuity via `GET /api/security/audit/verify`.
- **DPDP / GDPR Privacy**: Manage user consent records, data export downloads, erasure/anonymization approvals, and automatic retention purges.

## 2. Feature Flags & Multi-Tenant Governance
- Manage progressive rollouts via **What's New → Feature Flags** or `PUT /api/release/flags/:key` (supports deterministic percentage rollouts, role allowlists, and tenant scoping).
- Onboard new campuses/colleges via **Scale & Multi-Tenant Hub** with isolated branding, domains, SLA calendars, and tenant-scoped queries.

## 3. Enterprise Integrations & Developer API
- Configure Telegram, Slack, Microsoft Teams, and WhatsApp bots; Google/Outlook OAuth calendars + ICS feeds; Moodle/REST/CSV/SCIM 2.0 ERP sync; HMAC-SHA256 outbound webhooks; and scoped Public Developer API keys (`/api/v1/*`).

## 4. Cloud-Native Deployment & Observability
- Deploy via Helm (`infra/helm/campus-cms`) with `values-staging.yaml` or `values-production.yaml`.
- Monitor OpenTelemetry traces (`traceparent` / `X-Trace-Id`), Sentry error feeds, Loki/ELK JSON logs, Prometheus `/metrics`, and Grafana SRE alerts.
