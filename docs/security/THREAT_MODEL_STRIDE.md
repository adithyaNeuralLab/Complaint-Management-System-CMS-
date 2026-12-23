# STRIDE Threat Model — Smart Complaint Management System (CMS) v4.10.0

## 1. System Scope & Trust Boundaries

| Boundary | Components Crossing Boundary | Controls |
| :--- | :--- | :--- |
| **TB-1: Public Internet → API Gateway / Express** | Anonymous complaint portal, login/register, WebAuthn ceremonies, public bulletin, webhooks | TLS/HSTS, CORS allowlist, IP Allow/Deny CIDR filter, rate limiters, CAPTCHA/Turnstile, CSP headers |
| **TB-2: Authenticated User → RBAC API** | Students, Parents, Faculty, Coordinators, HODs, Admins, Super Admins | JWT access + rotating refresh tokens, TOTP 2FA / Passkeys, Fine-Grained Permission Matrix (`RoleDefinition`), optimistic concurrency (`version`) |
| **TB-3: Express Backend → MongoDB Data Store** | Users, Confidential Complaints, Audit Logs, Consent & Erasure Records | NoSQL `$`/`.` sanitization, strict Zod schemas, AES-256-GCM field-level encryption with key rotation, SHA-256 hash-chained `AuditLog` |
| **TB-4: Express Backend → External Providers** | LLM APIs (OpenAI/Claude/Gemini/Ollama), SMTP/Twilio/MSG91/WhatsApp, HIBP k-anonymity, Turnstile | Admin `"Allow external AI"` gate, PII masking before LLM, prompt-injection guardrails, SSRF `isSafeExternalUrl`, HIBP 5-char SHA-1 prefix k-anonymity |
| **TB-5: Express Backend → Real-Time Streams** | Socket.IO rooms & SSE `/api/events` | JWT Socket.IO handshake auth, server-side internal-note redaction, confidentiality filtering |

---

## 2. High-Value Assets
1. **Confidential & Anonymous Grievance Records** (harassment, ragging, safety whistleblowing).
2. **User Identities & Credentials** (scrypt hashes, TOTP secrets, WebAuthn public keys, JWT signing secrets).
3. **Immutable Governance Audit Trail** (compliance evidence for NAAC/NBA/IQAC & legal audits).
4. **Institutional PII Subject to India DPDP Act 2023 & GDPR** (student emails, phones, consent ledgers, erasure logs).
5. **Administrative Controls** (RBAC matrix, encryption keyring, scheduled reports, IP rules).

---

## 3. STRIDE Threat Analysis Matrix

| Category | Threat Scenario | Attack Vector | Implemented Mitigations (Code References) | Residual Risk & Follow-Up |
| :--- | :--- | :--- | :--- | :--- |
| **S — Spoofing** | Credential stuffing, password reuse, phishing, or token replay | Stolen passwords from third-party breaches; replaying WebAuthn assertions or refresh tokens | • WebAuthn/Passkeys (ES256/RS256, RP ID hash, UP flag, `signCount` replay check, single-use HMAC challenge) (`services/security/webauthnService.ts`)<br>• HIBP k-anonymity breach check (`checkPasswordBreachKAnonymity`)<br>• 5-attempt lockout + TOTP 2FA + rotating single-use refresh tokens (`routes/authRoutes.ts`)<br>• Impossible-travel Haversine velocity alert (`evaluateImpossibleTravel`) | Low — recommend enforcing WebAuthn/2FA for all `Administrator` & `Super Administrator` accounts in production. |
| **T — Tampering** | Post-hoc modification or deletion of audit logs; unauthorized ticket edits; NoSQL injection | Compromised DB credential alters `AuditLog`; malicious query payload `$where` / `__proto__` | • Tamper-evident SHA-256 hash chain on `AuditLog` (`seq`, `prevHash`, `entryHash`) + `GET /api/security/audit/verify` (`services/security/auditChainService.ts`)<br>• Prototype-pollution & NoSQL `$`/`.` sanitizer (`utils/security.ts`)<br>• Zod request validation & allowlisted NL Analytics Query Plan AST (`services/analytics/nlAnalyticsService.ts`)<br>• SHA-256 checksummed evidence uploads & magic-byte validation | Low — mirror latest `entryHash` periodically to external append-only WORM storage (e.g. S3 Object Lock). |
| **R — Repudiation** | Admin denies changing role permissions, approving erasure, or rotating keys | Missing actor attribution or unsigned admin actions | • Automatic hash-chained `AuditLog` entries on every login, passkey registration, RBAC edit, key rotation, consent change, erasure approval, and retention purge (`routes/securityRoutes.ts`, `routes/privacyRoutes.ts`)<br>• Structured Pino JSON logs with `X-Request-Id` correlation | Low — centralize Pino JSON logs in SIEM (ELK / Loki / Datadog). |
| **I — Information Disclosure** | Unauthorized read of confidential complaints, anonymous reporter deanonymization, PII leakage to LLMs, DB dump exposure | Compromised MongoDB snapshot; student querying confidential drill-down or internal notes; prompt injection | • AES-256-GCM field-level encryption (`enc:v1:<keyId>:...`) for confidential complaint descriptions & contacts with zero-downtime key rotation (`services/security/fieldEncryptionService.ts`)<br>• Truly anonymous portal stores only SHA-256 token hash + AES-256-GCM optional contact (`services/feedback/anonymousService.ts`)<br>• Server-side `canViewerAccessConfidential` & `redactComplaintForViewer` across REST, Drill-Down & Socket.IO<br>• Automatic PII masking before external LLM calls + Pino log redaction of secrets/tokens | Low — store `FIELD_ENCRYPTION_KEYS` in KMS/Vault (AWS KMS / GCP KMS / HashiCorp Vault) in production. |
| **D — Denial of Service** | Spam flooding public registration/anonymous forms or exhausting DB/SSE connections | Automated bot submissions, oversized payloads, slowloris | • Per-IP rate limiters (`authRateLimiter`, `anonymousSubmitLimiter`, global limiter)<br>• CAPTCHA / Cloudflare Turnstile verification (`verifyPublicFormChallenge`)<br>• IP Allow/Deny CIDR enforcement (`ipAccessControlMiddleware`)<br>• 2 MB JSON payload cap, compound MongoDB indexes, graceful `SIGTERM` connection draining | Medium — place behind CDN/WAF (Cloudflare / AWS WAF) for Layer 3/4 DDoS absorption. |
| **E — Elevation of Privilege** | Student or Coordinator accesses Super Admin RBAC editor, budget e-sign, or key rotation | Broken access control / IDOR / horizontal escalation | • Fine-Grained Permission Matrix (`RoleDefinition`) with `requirePermission(...)` & `requireRoles(...)` (`services/security/rbacMatrixService.ts`)<br>• Built-in 7 system roles protected against deletion; `security.manage_rbac` restricted to `Super Administrator`<br>• Explicit RBAC denial integration test matrix (`rbac.integration.test.ts`, `security-privacy.integration.test.ts`) | Low — review custom roles quarterly via Audit Log & RBAC matrix UI. |
