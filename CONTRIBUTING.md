# Contributing to Smart Complaint Management System (CMS)

Thank you for contributing to **Campus CMS v5.0.0**!

## Branching & Commit Conventions
- **GitFlow branches**:
  - `main` — Production releases (tagged `vX.Y.Z`, protected by CI).
  - `develop` — Integration branch for upcoming releases.
  - `feature/<slug>` — New capabilities branched from `develop`.
  - `release/vX.Y.Z` — Release hardening branches merged to `main`.
- **Conventional Commits** (enforced by Husky + commitlint):
  - `feat(scope): ...`, `fix(scope): ...`, `docs(scope): ...`, `test(scope): ...`, `chore(scope): ...`

## Local Development Workflow
1. Install dependencies:
   ```bash
   npm ci
   npm --prefix complaint-management-frontend ci
   npm --prefix complaint-management-frontend/backend ci
   ```
2. Run lint, typecheck, build, and tests before opening a PR:
   ```bash
   npm run lint
   npm run build
   npm test
   npm --prefix complaint-management-frontend run i18n:report
   ```
3. All new API routes must include:
   - Zod request validation schemas (`backend/schemas/`)
   - Strict TypeScript (`allowJs: false`) with zero `console.*` calls (use `logger`)
   - RBAC permission checks & tenant isolation (`tenant_id`)
   - OpenAPI 3.0 documentation (`backend/utils/openapi.ts`)
   - Integration tests (`backend/tests/integration/`) and i18n keys across all 9 locales (`EN/KN/HI/TA/TE/ML/MR/BN/UR`)
