# API & Developer Guide

Campus CMS v5.0.0 exposes a strictly validated **Express 5 + TypeScript + Zod** REST API with interactive OpenAPI 3.0 documentation at `/api/docs` (JSON spec at `/api/openapi.json`).

## Headers & Correlation
- Every response includes `X-Request-Id`, `X-Trace-Id`, and W3C `traceparent` for end-to-end distributed tracing.
- Multi-tenant requests can specify `X-Tenant-Id: <slug>` (defaults to `default`).
- Consistent error envelope:
```json
{
  "success": false,
  "code": "VALIDATION_ERROR",
  "message": "Request validation failed",
  "details": [{ "field": "body.email", "message": "Invalid email" }]
}
```

## Core Endpoint Groups
| Prefix | Purpose |
| :--- | :--- |
| `/api/health/live`, `/api/health/ready`, `/metrics` | K8s probes & Prometheus SRE metrics |
| `/api/auth/*`, `/api/security/*` | JWT + Refresh Rotation, TOTP 2FA, WebAuthn Passkeys, RBAC Matrix, Hash-Chain Audit, DPDP/GDPR |
| `/api/complaints/*`, `/api/triage/*` | Cursor-paginated CRUD, Incidents, Auto-Assignment, SLA Risk, Triage Rules |
| `/api/ai/*`, `/api/analytics/*` | Multi-LLM RAG Chatbot (SSE streaming), NL Analytics, Forecasting, Custom Reports |
| `/api/campus-services/*`, `/api/iot/*` | Hostel, Mess, Transport, Lost & Found, Statutory Cell, IoT Telemetry, PM, Spare Parts |
| `/api/integrations/*`, `/api/v1/*` | Chat Bots, Calendar ICS/OAuth, ERP/SCIM, HMAC Webhooks, Scoped Public Developer API |
| `/api/mobile/*`, `/api/scale/*` | FCM/APNs Push, Geofence, Offline Sync, Redis Cache, Full-Text Search, Object Storage, Tenants |
| `/api/release/*` | Feature Flags (`GET/POST/PUT/DELETE /flags`), `GET /whats-new`, `GET /observability/status` |
