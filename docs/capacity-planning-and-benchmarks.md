# Capacity Planning, Scaling Architecture & Benchmarks Template (v4.15.0)

This guide defines horizontal scaling targets, resource sizing, MongoDB/Redis tuning, and a reproducible before/after benchmarking template for Campus CMS.

---

## 1. Target SLOs & Load Profiles

| Metric | Target SLO | Measured By |
| :--- | :--- | :--- |
| **API Availability** | ≥ 99.9% | `/api/health/ready` + Prometheus |
| **Cursor Feed Latency (`p95`)** | < 120 ms | `k6` (`cms_cursor_pagination_ms`) |
| **Global Fuzzy Search (`p95`)** | < 200 ms | `k6` (`cms_fuzzy_search_ms`) |
| **Complaint Submit (`p95`)** | < 350 ms | `k6` (`cms_complaint_submit_ms`) |
| **Overall API `p95` / `p99`** | < 250 ms / < 600 ms | `k6` (`http_req_duration`) |
| **Error Rate** | < 1.0% | `k6` (`http_req_failed`) |
| **Lighthouse Scores** | ≥ 90 (Perf, A11y, Best Practices, PWA) | `lhci autorun` (`lighthouserc.json`) |

---

## 2. Campus Sizing Tiers (Multi-Tenant & Single-Campus)

| Campus Tier | Total Users | Peak Concurrent Users (CCU) | Sustained / Peak RPS | Node.js API Replicas | MongoDB Replica Set | Redis (Cache + Rate Limit + BullMQ) | Object Storage |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Small College** | 5,000 | 250 | 40 / 120 RPS | 2 × (1 vCPU, 1 GB RAM) | 3-node M10 (2 vCPU, 2 GB RAM, 20 GB NVMe) | 1 × 512 MB | Local / MinIO (50 GB) |
| **University Campus** | 25,000 | 1,250 | 180 / 500 RPS | 4 × (2 vCPU, 2 GB RAM) + HPA | 3-node M30 (2 vCPU, 8 GB RAM, 100 GB NVMe) | Primary + Replica (2 GB) | S3 / MinIO + CDN (500 GB) |
| **Multi-Tenant Consortium (10+ Campuses)** | 100,000+ | 5,000 | 600 / 1,800 RPS | 8–16 × (2 vCPU, 4 GB RAM) + K8s HPA | Sharded / M50 (8 vCPU, 32 GB RAM, 500 GB NVMe) | Redis Cluster (8 GB) | S3 / Azure Blob + CloudFront + Lifecycle Tiering (2 TB+) |

---

## 3. Index & Cache Memory Budgets

1. **MongoDB Working Set**: Keep compound indexes (`{ tenantId, is_archived, status, createdAt, _id }`, `{ tenantId, category, priority, createdAt }`, `{ tenantId, department, sla_due_at }`, and text index) resident in WiredTiger cache. Run:
   ```bash
   npm --prefix complaint-management-frontend/backend run db:indexes
   ```
   Verify `winningStage: "IXSCAN"` and `totalDocsExamined ≈ nReturned` via `GET /api/scale/indexes/explain`.
2. **Redis Sizing**:
   - Config/Branding/KB caches: ~50 KB per tenant (`TTL = 120s`, auto-invalidated on writes).
   - Distributed Rate Limit counters: ~64 bytes per active IP/key window (`PEXPIRE = 60s`).
   - BullMQ outbound notification queue: ~2 KB per queued job.
3. **Object Storage Cost Savings via Lifecycle Rules**:
   - Standard (0–30 days) → Infrequent Access (30–90 days, ~45% cheaper) → Archive/Glacier (90–365 days, ~80% cheaper) → Expire (>365 days or per-tenant DPDP/GDPR policy).

---

## 4. Before / After Benchmarks Template

Run benchmarks before and after enabling v4.15.0 optimizations and fill in the observed values:

### A. Backend & Database (`k6` + MongoDB `explain()`)
| Benchmark | Before (v4.14.0 Offset + No Cache) | After (v4.15.0 Cursor + Redis + Compound Indexes) | Delta |
| :--- | :--- | :--- | :--- |
| `GET /api/complaints` (page 50 of 50k tickets) `p95` | `___ ms` (`COLLSCAN` / skip scan) | `___ ms` (`IXSCAN`, `GET /api/scale/complaints/cursor`) | `___ %` |
| `totalDocsExamined` per 20-item page | `___ docs` | `20 docs` (`IXSCAN`) | `___ %` |
| `GET /api/scale/tenants/branding` `p95` (cached) | `___ ms` | `___ ms` (Redis/LRU hit) | `___ %` |
| `GET /api/scale/search?q=wifii` `p95` | N/A (exact regex only) | `___ ms` (typo-tolerant fuzzy) | — |
| Sustained throughput @ 150 VUs (`k6`) | `___ RPS` (`p95 ___ ms`) | `___ RPS` (`p95 ___ ms`) | `___ %` |

### B. Frontend Bundle, Virtualization & Lighthouse (`analyze:bundle` + `lhci`)
| Metric | Before (Monolithic Bundle) | After (v4.15.0 Lazy Routes + Manual Chunks + Virtualization) | Budget |
| :--- | :--- | :--- | :--- |
| Initial Entry JS (gzip) | `___ KB` | `___ KB` (`npm --prefix complaint-management-frontend run analyze:bundle`) | < 200 KB |
| DOM Nodes for 2,000-row Table | `2,000+ rows` | `~12 rows` (`VirtualizedList`) | O(viewport) |
| Lighthouse Performance | `___` | `___` | ≥ 90 |
| Lighthouse Accessibility | `___` | `___` | ≥ 90 |
| Lighthouse Best Practices | `___` | `___` | ≥ 90 |
| Lighthouse PWA | `___` | `___` | ≥ 90 |
