# Yi-Candidate360 multi-tenant upgrade

## What changed

- Added Mongoose-managed connection lifecycle in `src/lib/db/mongodb.ts` and Mongoose models/indexes in `src/lib/db/models/index.ts` for tenants, users, candidates, journeys, programmes, batches, enrolments, training, assessments, recruitment, interviews, share links, audit logs, subscription usage and candidate documents.
- Tenant records carry branding, custom domain/subdomain, timezone, currency, footer, configurable candidate stages/document requirements and subscription limits.
- Added tenant context to authenticated users, host-to-tenant login resolution, suspended-tenant login blocking and tenant-scoped resource queries/mutations in the core resource, dashboard, export, share, config, training, assessment, journey and user APIs.
- Added `SUPER_ADMIN`, tenant-admin compatibility (`TENANT_ADMIN` is normalized to the existing Admin UI role), Recruiter and Interviewer role support with permission helpers in `src/lib/authz.ts`.
- Added a Super Admin console and APIs for tenant plan/status changes, system health and global audit retrieval.
- Added tenant branding/configuration UI, daily usage snapshots, candidate/user plan-limit enforcement and reporting metrics.
- Replaced Proxy Number/Email with Secondary Phone/Email and Emergency Contact Name/Relationship in the candidate form and Zod schema. The migration script copies existing values and unsets legacy fields.
- Added interview status/scorecard schema fields and structured interview form support.
- Added password-protected share links, expiry, access logs/view counts and candidate self-service contact/profile updates. Assessment scores are included in the shared candidate progress view.
- Added CSV, Excel and PDF candidate exports with tenant filtering and audit events.

## Required migration

Back up the production database first. Deploy the code to a maintenance window and run:

```bash
npm install
npm run migrate:tenants
```

The migration creates/uses the default `yi-consultations` tenant, assigns existing tenant-owned records to it, migrates `proxyPhone`/`proxyEmail` to the secondary contact fields, removes selected legacy global unique indexes and creates the new tenant-scoped Mongoose indexes. Review duplicate tenant-local codes/emails before running this against production. Do not skip the backup. Restart the application after the migration so every app process refreshes its Mongoose index state.

For a first installation, use `/setup` to create the first tenant administrator. To provision a global Super Admin, set `SEED_SUPER_ADMIN_EMAIL`, `SEED_SUPER_ADMIN_PASSWORD` and optionally `SEED_SUPER_ADMIN_NAME`, then run `npm run seed`.

## Important implementation boundary / remaining production integrations

This is a staged migration, not yet a zero-legacy persistence rewrite. Mongoose now owns the connection, model definitions, schema validation for migrated write paths, and model indexes. A compatibility bridge remains in `getDb()` because several pre-existing services still use the MongoDB driver's collection API. Those remaining collection operations must be migrated to their corresponding Mongoose models before the compatibility bridge can be removed. New/updated candidate, journey, interview, tenant-settings, share-link, user and tenant-scoped audit writes use Mongoose models.

The repository did not contain an object-storage integration. Logo management therefore accepts a validated HTTPS/HTTP URL; it does not upload binary files. Candidate self-service updates profile/contact fields and displays assessment results, but binary compliance-document upload requires an object-storage provider (S3, Cloudinary, Azure Blob, etc.) and a malware-scanning/retention policy. The document schema and tenant document requirements are foundations only.

Custom domain/subdomain values are stored and used during host-to-tenant login resolution. Production DNS ownership verification, TLS provisioning and hosting-provider domain attachment still need to be configured operationally. Subscription plans and usage caps are enforced from tenant configuration, but payment collection, invoices and recurring subscription lifecycle require a billing provider integration (for example Stripe/Razorpay). The PDF export is a compact report preview (up to 35 rows); the existing Excel export supports larger filtered exports.

## Verification

The source files passed a TypeScript/TSX syntax-transpilation check. A full `npm run typecheck`, `npm run lint`, test suite and production build could not be run in this environment because dependency installation timed out and `node_modules` was not available. Run all four checks after installing dependencies in your development/CI environment before production deployment.
