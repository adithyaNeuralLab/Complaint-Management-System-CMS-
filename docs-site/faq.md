# Frequently Asked Questions (FAQ)

### Can Campus CMS run without Redis, S3, or external LLM keys?
Yes. Every external dependency has a graceful production-safe fallback:
- **Redis absent** → in-memory cache, in-process rate limiter, and in-process notification queue.
- **External LLM disabled/down** → local deterministic `nlpEngine` + local RAG vector index.
- **S3/Azure absent** → local disk object storage with SHA-256 integrity hashing.
- **MongoDB unavailable in preview** → browser Interactive Demo Mode with full sample dataset.

### How is Urdu (`ur`) RTL handled?
Selecting Urdu updates `document.documentElement.lang = "ur"` and `document.documentElement.dir = "rtl"`, mirroring header controls, modals, and data tables automatically.

### How do I verify translation coverage across all 9 languages?
Run:
```bash
npm --prefix complaint-management-frontend run i18n:report
```

### How are Docker images signed and verified?
Tagging a release (`v*`) triggers `.github/workflows/supply-chain-security.yml`, which scans with Trivy, generates a CycloneDX SBOM (`sbom.cdx.json`), and signs the container image using keyless Cosign (Sigstore OIDC).
