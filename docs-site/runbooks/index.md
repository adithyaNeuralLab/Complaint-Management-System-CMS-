# Production SRE Runbooks

## 1. High HTTP 5xx Error Rate (`CampusCmsHighErrorRate`)
1. Open Grafana dashboard `monitoring/grafana/campus-cms-sre-observability-dashboard.json` and check recent deploy SHA.
2. Inspect Loki/ELK logs filtered by `level >= 50` and copy the `traceId` / `requestId`.
3. Check `/api/health/ready` on affected pods (`kubectl -n campus-cms get pods`).
4. If regression started after a Canary rollout, immediately rollback:
   ```bash
   helm -n campus-cms rollback campus-cms 0
   ```

## 2. SLA Sweep Failure (`CampusCmsSlaSweepFailure`)
1. Verify MongoDB connectivity and index health (`npm --prefix complaint-management-frontend/backend run db:indexes`).
2. Check backend logs for `sla_sweep` errors and confirm `working_days` / `holidays` in `SystemConfig`.
3. Trigger a manual verification check via Admin Console → Operations & SLA.

## 3. Notification Queue Backlog / Dead-Letter Spike (`CampusCmsQueueBacklog`)
1. Check Redis health (`redis-cli ping`) and SMTP/Twilio/WhatsApp provider status.
2. Open **Notifications Hub → Failed Jobs** in the UI to inspect dead-letter payloads and retry failed batches after provider recovery.

## 4. Monthly Cloud Backup & Restore Drill
- Automated daily backups run via Kubernetes CronJob `campus-cms-daily-backup` (`infra/k8s/manifests.yaml`) to encrypted AWS S3 (`infra/terraform/main.tf`).
- Automated monthly restore drills run via `campus-cms-restore-drill` and `.github/workflows/deploy-release.yml` (schedule `0 4 1 * *`), verifying SHA-256 checksums before restoring into an ephemeral verification database.
