# System Architecture

## High-Level Cloud-Native Topology

```mermaid
flowchart LR
  subgraph Clients["Clients (9 Languages + RTL Urdu)"]
    Web["React 19 + Vite 8 PWA\n(Dexie Offline + Code Split)"]
    Mobile["Capacitor 6 Mobile App\n(FCM/APNs, Biometrics, GPS, QR)"]
    Bots["Telegram / Slack / Teams / WhatsApp\n& Inbound Email"]
    IoT["Campus IoT Sensors\n(MQTT / HTTPS Webhook)"]
  end

  subgraph Edge["Kubernetes Ingress / TLS & Canary Router"]
    Ingress["NGINX / Istio Ingress\n(TLS + Canary Weighting)"]
  end

  subgraph Core["Campus CMS Backend Pods (HPA 2..12)"]
    API["Express 5 + TypeScript + Zod\nREST + SSE + Socket.IO"]
    LLM["Provider-Agnostic LLM + RAG\n(OpenAI / Claude / Gemini / Ollama)"]
    Queue["BullMQ Notification & Digest Workers"]
    Flags["Feature Flags + Multi-Tenant Guard"]
  end

  subgraph Data["Data & Object Layer"]
    Mongo[("MongoDB 7\nCompound IXSCAN + Text Indexes")]
    Redis[("Redis 7\nCache + Distributed Rate Limit + BullMQ")]
    S3[("S3 / MinIO / Azure Blob\n+ ClamAV + Lifecycle Rules")]
  end

  subgraph SRE["Observability & Supply Chain"]
    OTel["OpenTelemetry W3C Traces"]
    Prom["Prometheus /metrics + Alert Rules"]
    Grafana["Grafana SRE Dashboards"]
    Logs["Pino JSON -> Loki / ELK + Sentry"]
  end

  Clients --> Ingress --> API
  API --> LLM
  API --> Queue
  API --> Flags
  API --> Mongo
  API --> Redis
  API --> S3
  API --> OTel
  API --> Prom --> Grafana
  API --> Logs
```

## Multi-Tenant & Security Defense-in-Depth

```mermaid
sequenceDiagram
  participant C as Client (JWT / Passkey / API Key)
  participant M as Middleware (Trace + Tenant + RateLimit + Zod)
  participant R as Route + Fine-Grained RBAC
  participant S as Service (AES-256-GCM + Audit Hash Chain)
  participant DB as MongoDB (tenant_id Scoped)

  C->>M: Request + X-Tenant-Id + traceparent
  M->>M: Validate JWT/Passkey, Distributed Redis Limit, Zod Schema
  M->>R: Authenticated req.user + req.tenantId + req.traceId
  R->>S: Verify Permission Matrix & Tenant Scope
  S->>DB: Query filtered strictly by tenant_id
  S->>DB: Append SHA-256 Hash-Chained Audit Entry
  S-->>C: JSON Response + X-Request-Id + X-Trace-Id
```
