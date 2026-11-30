# Authorization, recruitment and production scale notes

## Role boundaries

| Capability | Tenant Admin (`ADMIN`) | Recruiter | Trainer | Interviewer |
|---|---:|---:|---:|---:|
| Tenant-wide candidate and batch oversight | Yes | Candidate/batch views according to existing routes | No; assigned scope only | No |
| Recruitment companies and job openings | Manage | Manage | Read-only, safe fields only | No |
| Create/update applications and follow-ups | Yes | Yes | Yes, assigned-batch candidates or Admin-granted candidate access | No |
| Interview management | Yes | Yes | No | Interview workspace only |
| Grant/revoke cross-batch Trainer access to a candidate | Yes | No | No | No |
| Tenant administration, users, exports and configuration | Yes | Existing Recruiter permissions only | No | No |

`TENANT_ADMIN` continues to normalize to the existing request role `ADMIN`; this preserves the current persisted role and sign-in behavior. All authorization is derived from the server-side session and database user, never from client-provided role values.

## Trainer candidate scope

Trainer access is computed from current active `batchTrainerAssignments` plus the legacy `batches.responsibleTrainerId` relationship. Candidate journeys enter scope through active enrolments in those batches. An Admin can separately grant a Trainer temporary or non-expiring access to a candidate; the grant is tenant-scoped, recorded with grantor/reason/time, and immediately revocable. Expired or revoked grants are ignored by authorization checks.

No second trainer assignment system has been added. A batch still has at most one current responsible Trainer, with the existing history collection retained.

## Recruitment data and audit trail

Each application remains independent. The application stores a snapshot of the candidate, batch, company, role and experience at creation so that later changes to a job opening or enrolment do not rewrite historical application context. Candidate journey reassignment is rejected; create a separate application to represent a separate candidate/opportunity relationship.

Rejection requires a structured reason and employer feedback. Withdrawal requires a reason. On-hold requires a reason and a scheduled follow-up. Follow-up date/notes and application status changes are recorded in `applicationActivities`; recruiter/trainer internal notes remain distinct from employer feedback and are not part of the public candidate-share DTO.

## Indexes and database access

Tenant-owned models include tenant-scoped creation/update indexes. This change adds query indexes for Trainer assignment lookup, candidate grants, application status and follow-up scheduling. Query handlers always include `tenantId` in database access. Application list and follow-up endpoints page results and cap page size at 100. Generic free-text lookup currently uses escaped case-insensitive substring regexes; at larger tenant volumes, migrate these searchable views to MongoDB Atlas Search (or pre-normalised indexed search keys) rather than relying on collection scans.

MongoDB pool settings are environment-configurable. Pool sizes are **per Node.js application instance**: calculate `instance count × maxPoolSize` against the MongoDB Atlas connection budget before increasing them. Do not raise pool size simply because traffic increases.

## Production scale path

The codebase remains stateless between requests and can be deployed as multiple Next.js instances behind a load balancer. For sustained high traffic, the following operational components are recommended before increasing replica count substantially:

1. Use a properly sized MongoDB Atlas cluster, monitor query plans/slow queries, and add any tenant-specific compound indexes based on observed workloads.
2. Replace the MongoDB fixed-window rate-limit adapter with shared Redis/Upstash when limiter writes become material database load. The current Mongo adapter is shared across app instances and hashes caller-provided keys, but it still consumes primary database capacity.
3. Move email, Google Drive permission fan-out, exports and other long-running work to a durable queue/worker. Keep API requests bounded and return a job/result reference for large batches.
4. Add centralized structured logs, error reporting, traces, database pool metrics, queue depth and endpoint latency dashboards; alert on elevated 4xx/5xx rates and database saturation.
5. Load-test realistic tenant sizes and concurrency before choosing replica, pool, rate-limit and pagination values. This repository change does not constitute a production load test or guarantee a specific requests-per-second figure.

## Security and rollout checklist

- Keep `.env` files out of source control and deployment artifacts. Populate deployment secrets independently; `.env.example` contains placeholders only.
- Use TLS in production. The app sends HSTS in production along with content-type, framing, referrer and permissions headers.
- Keep `AUTH_SECRET`, `FIELD_ENCRYPTION_KEY`, and `GOOGLE_TOKEN_ENCRYPTION_KEY` high entropy and different from each other. Rotating encryption keys requires a planned data re-encryption migration.
- Verify every tenant-owned legacy record has `tenantId`. If the existing index bootstrap logs that indexes were deferred, run `npm run migrate:tenants`, inspect its output, and restart the app before relying on the model indexes.
- Deploy the same MongoDB cluster/DB and secret values consistently to all app instances.
- Revoke unneeded candidate access grants and remove inactive Trainer accounts using the normal user lifecycle.
- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` in CI. Add integration tests for tenant isolation, grant expiry/revocation and role-denied requests before production rollout.
