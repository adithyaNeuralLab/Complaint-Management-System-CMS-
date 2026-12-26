# Enterprise Integrations & Developer API Security Notes (v4.13.0)

This document summarizes the security controls protecting all external integrations in Campus CMS v4.13.0.

## 1. Chat-Channel Bots (Telegram, Slack, Microsoft Teams, WhatsApp Cloud API)
- **Cryptographic Webhook Verification**:
  - **Slack**: Verifies `X-Slack-Signature` (`v0=HMAC-SHA256(secret, "v0:<ts>:<rawBody>")`) over exact captured raw request bytes (`req.rawBody`) and rejects timestamps older than **5 minutes** (replay protection).
  - **Telegram**: Constant-time (`crypto.timingSafeEqual`) comparison of `X-Telegram-Bot-Api-Secret-Token`.
  - **WhatsApp Cloud API**: Verifies `GET` subscription challenge (`hub.verify_token`) and `POST` `X-Hub-Signature-256` (`sha256=HMAC-SHA256(appSecret, rawBody)`).
  - **Microsoft Teams**: Verifies `Authorization: HMAC <base64>` (HMAC-SHA256 over raw body) or `X-Teams-Webhook-Secret`.
- **Shared AI Guardrails**: All natural-language messages route through the existing RAG + LLM chatbot pipeline with prompt-injection defenses, PII masking before external AI, and exclusion of confidential complaints from RAG context.

## 2. Calendar Sync (Google / Outlook OAuth 2.0 & Personal `.ics` Feeds)
- **Encrypted OAuth Tokens**: OAuth access and refresh tokens are encrypted at rest using the platform's AES-256-GCM keyring (`encryptField`) and never returned in API responses.
- **CSRF State Protection**: OAuth authorization URLs embed an HMAC-SHA256 signed `state` nonce bound to provider and user email.
- **Revocable ICS Feed Tokens**: Each user's RFC 5545 `.ics` subscription URL uses a 160-bit CSPRNG token (`POST /api/integrations/calendar/ics/rotate` immediately revokes prior URLs with HTTP 404).

## 3. ERP / LMS Connectors & SCIM 2.0 Provisioning
- **Privilege Escalation Prevention**: External Moodle/REST/CSV/SCIM directories are strictly blocked from assigning `Administrator` or `Super Administrator` roles (`ROLE_ESCALATION_BLOCKED` conflict logged; SCIM downgrades privileged role assertions to `Student`).
- **Identity Collision Guards**: Incoming records whose `studentOrStaffId` collides with another email (`ROLL_ID_EMAIL_COLLISION`) or changes a user's department (`DEPARTMENT_MISMATCH`) are quarantined into the Conflict Report for explicit Admin approval.
- **SSRF & Secret Hygiene**: Connector URLs are validated with `isSafeExternalUrl` (HTTPS-only, private/loopback CIDRs blocked), and connector credentials are AES-256-GCM encrypted at rest. SCIM endpoints require constant-time `SCIM_BEARER_TOKEN` verification or an Admin JWT.

## 4. Outbound Webhooks
- **HMAC-SHA256 Signing**: Every outbound delivery includes `X-CMS-Event`, `X-CMS-Delivery-Id`, `X-CMS-Timestamp`, and `X-CMS-Signature-256: sha256=HMAC-SHA256(secret, "<timestamp>.<rawJsonBody>")`. Consumers should verify signatures with constant-time comparison and enforce a 5-minute timestamp window.
- **One-Time Secret Disclosure**: Webhook signing secrets are returned once upon creation, stored encrypted for signing + SHA-256 hashed, and never re-exposed in `GET /api/integrations/webhooks`.
- **SSRF Prevention & Bounded Retries**: `targetUrl` must pass `isSafeExternalUrl` both at registration and before delivery; retries are bounded (max 5 attempts) with backoff and dead-letter logging.

## 5. Public Developer API (`/api/v1/*`)
- **Hashed Keys Only**: API keys (`cms_live_...`) are shown once on creation; only SHA-256 hashes (`keyHash`) and non-sensitive prefixes (`keyPrefix`) are persisted.
- **Least-Privilege Scopes**: Every `/api/v1/*` route enforces explicit scope checks (`complaints:read`, `complaints:write`, `analytics:read`, etc.), returning `403` on missing scope. Non-admin users cannot mint keys with `webhooks:manage` or `erp:sync`.
- **Per-Key Sliding-Window Rate Limits**: Each key enforces its configured `rateLimitPerMin`, emitting `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset` headers and returning `429` with usage audit logging on excess traffic.
- **Confidentiality Isolation**: Public `/api/v1/complaints` and `/api/v1/stats` automatically exclude `is_confidential: true` complaints.

## 6. Email-to-Ticket Inbound Parser
- **Authenticated Ingestion**: `POST /api/integrations/email/inbound` requires `X-Email-Webhook-Secret` (constant-time check) or a Staff/Admin JWT.
- **Email Loop & Bounce Prevention**: Suppresses `Auto-Submitted` (`!= no`), `X-Auto-Response-Suppress`, `mailer-daemon@`, `postmaster@`, `noreply@`, and duplicate `Message-ID`s (`ignored_auto_reply` / `duplicate_message`).
- **Safe Threading & Sanitization**: Strips HTML `<script>`/`<style>` tags and quoted reply chains before appending threaded comments matched via `[CMP-YYYY-NNNN]` or `In-Reply-To`/`References` headers.
