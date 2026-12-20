# CI/CD Pipeline Guide

**Workflow File:** [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)  
**Git Remote:** `https://github.com/punarmilan/Inquiry_Business_v1.git` (`GitHub Actions`)  
**Status:** `VERIFIED` (workflow YAML validated locally with `ALL_YAML_VALID=true`; remote execution in GitHub Actions is `PENDING APPROVAL` to push and provision GitHub secrets/environments).

---

## 1. Branching & Release Promotion Model

- **`feature/*` -> Pull Request -> `staging` / `main`:** Runs the full `quality` gate automatically on PRs.
- **`staging` branch push (or `workflow_dispatch` `target=staging`):** Runs `quality` -> builds/scans/pushes immutable images once -> promotes the verified artifact to isolated staging (`deploy-staging`, when `vars.VPS_DEPLOY_ENABLED == 'true'`).
- **`v*.*.*` tag push (or `workflow_dispatch` `target=production`):** Runs `quality` -> `build-and-publish` -> pauses at the **manual GitHub `production` Environment approval gate** (`deploy-production`) -> executes pre-deploy backup and promotes the exact pre-built artifact via `ie-release`. Production **never rebuilds** a different Docker image from source.

---

## 2. Pipeline Jobs & Controls

### Job 1: `quality` (Continuous Integration)
Runs on `ubuntu-latest` with an isolated `mongo:7` service container (`127.0.0.1:27017`):
1. `npm ci` lockfile installs across all 5 packages (`mobile/backend`, `mobile/frontend`, `website/backend`, `website/frontend`, `website/admin-frontend`).
2. [`scripts/quality-check.ps1`](../scripts/quality-check.ps1): tracked secret-file check, backend `.js` `node --check`, `mobile/backend` tests (`154`), `mobile/frontend` `tsc --noEmit`, `website/frontend` build, `website/admin-frontend` build & ESLint.
3. Full `website/backend` test suite with `PHASE8_TEST_MONGO=mongodb://127.0.0.1:27017` (`128` tests, `0` skipped).
4. `mobile/frontend/tests/*.cjs` (`113` tests), `website/admin-frontend` JSON & dynamic UI tests (`5 + 24`), `website/frontend` Vitest (`13`).
5. Phase 12 schema audit (`audit-indexes.cjs`), pagination/migration/HTTP tests (`scripts/phase12/*.test.cjs`), and Step 10 monitoring/config/telemetry tests (`scripts/phase12-step10/*.test.cjs`).
6. Production dependency vulnerability audit (`npm audit --omit=dev --audit-level=critical`).

### Job 2: `build-and-publish` (Build Once, Scan & Sign Artifacts)
- Gated on `quality` success (`environment: candidate-build`, least-privilege `contents: read`, plus enforcing `npm audit --omit=dev --audit-level=critical` across all 5 packages).
- Builds `linux/amd64` Docker images **once** for `mobile-backend`, `website-backend`, `website-frontend`, and `admin-frontend` (staging admin runtime switches API origin at runtime via `client.ts`).
- Scans all 4 built images with **Trivy** (`aquasecurity/trivy-action@0.30.0`, `CRITICAL`, `ignore-unfixed: true`, `exit-code: '1'`).
- Verifies pushed immutable `@sha256:` digests via `docker buildx imagetools inspect`.
- Renders standalone `staging` & `production` Compose/gateway bundles from the same `images.env` via [`deploy/vps/render.cjs`](../deploy/vps/render.cjs), packages `candidate-staging.tgz` and `candidate-production.tgz` with `.sha256` checksums, and uploads `release-bundle-${{ github.sha }}`.

### Job 3 & Job 4: `deploy-staging` & `deploy-production`
- Requires repository variable `VPS_DEPLOY_ENABLED=true` and environment secrets `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`.
- `deploy-staging` runs before production (`workflow_dispatch`, `staging` branch, or `v*.*.*` tags) and runs live gateway smoke checks.
- `deploy-production` sets `needs: [build-and-publish, deploy-staging]` (`needs.deploy-staging.result == 'success'` required — failed staging deployment **cannot** trigger production deployment) and pauses for **manual approval** in GitHub's `production` environment.
- Transfers and SHA-256 checks `candidate-<stage>.tgz`, triggers pre-deploy backup (`ie-db-backup-restore backup production` for prod), and invokes root-owned `/usr/local/sbin/ie-release <stage> <sha>`.
- [`deploy/vps/release.sh`](../deploy/vps/release.sh) runs container health waits (`--wait-timeout 600`), `gateway nginx -t`, and live HTTP `200` checks across all routes; any failure automatically calls `rollback_app()` without touching the database.

---

## 3. Required GitHub Repository Configuration (Owner Action)

| Type | Name | Required In |
| --- | --- | --- |
| Environment Reviewers | `production` (required reviewer), `staging`, `candidate-build` | GitHub Repo Settings -> Environments |
| Branch Protection | Protect `main` (require `quality` status check + PR review) | GitHub Repo Settings -> Branches |
| Secrets (`candidate-build`) | `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` | GitHub Secrets |
| Secrets (`staging` / `production`) | `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` (least-privilege deploy user with `sudo` limited to `ie-release` & `ie-db-backup-restore`) | GitHub Environment Secrets |
| Variable | `VPS_DEPLOY_ENABLED` (`true` after VPS `/usr/local/sbin/ie-release` is installed; omit/`false` until ready) | GitHub Repository Variables |
