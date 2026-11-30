# Patch 01 — Next.js Server/Client component serialization

## Fixed

The Batches page previously passed an inline `extraActions` callback from a Server Component (`src/app/(internal)/batches/page.tsx`) to the Client Component `ResourceManager`. Next.js cannot serialize arbitrary functions across this boundary, which caused the runtime error:

`Functions cannot be passed directly to Client Components... extraActions={function extraActions}`

## Changes

- Replaced the callback prop with the serializable string prop `detailsHrefPrefix="/batches"`.
- Moved rendering of the batch details action inside the client-side `ResourceManager` component.
- The details URL is now generated on the client from the serializable prefix and each record ID.

## Apply

Replace the project source with this patched ZIP, or copy the two changed files into the existing project. Then restart the dev server:

```bash
npm run dev
```

This patch fixes the reported Server-to-Client function serialization error. It does not claim a full production build was run in this environment.


# Patch 02 — Theme, layout, application master data and form reliability

## UI and layout

- Added persistent Light and Dark modes using the topbar theme control and Ant Design theme algorithms.
- Reworked topbar into a single-row grid so branding, theme control, user identity and sign-out remain aligned.
- Normalised page padding, tab spacing, training workspace gutters, empty states and responsive layouts.
- Removed the ambiguity in Trainer empty states: candidate and batch visibility depends on active batch assignments and active enrolments.

## Dynamic application configuration

- Added Admin-managed values for qualifications, specialisations, additional certificates, target job roles and key skills under **Settings → App configuration**.
- Added authenticated configuration APIs with category allow-lists, duplicate prevention, soft-disable/reactivation and audit logging.
- Kept Programmes as full CRUD records under the Programmes module; active programmes are now used by candidate target-programme and batch selectors.
- Updated candidate profile editing to use the same centrally managed option values.

## Candidate registration and role handling

- Fixed the wizard submit path to read preserved values across all six steps with `form.getFieldsValue(true)`. Previously `validateFields()` on the final review step could return only currently mounted fields and omit data entered on earlier steps.
- Added safer optional numeric handling for blank year/CTC values.
- Added clear Admin-only registration messaging for Trainer accounts rather than silently redirecting away from the form. Admin registration remains protected by server authorization.

## Training and other forms

- Fixed Training workspace to receive the authenticated Admin/Trainer role from the Server Component instead of hard-coding `TRAINER`.
- Training session/assessment forms wait for eligible batch dropdown options and explain how to resolve an empty list. Admins need a valid active/upcoming batch; Trainers need one assigned to them.
- Attendance and results screens now explain the initial setup path when no eligible batch or training activity exists.
- Added server-side Admin route guards to Settings, Programmes, Recruitment, Placements and Reports. Existing API permission checks remain in place.
- Dynamic resource-backed dropdowns now report loading failures and provide a retry action.

## Permissions as of Patch 02 (superseded by Patch 04)

At the time of Patch 02, recruitment remained Admin-only. Patch 04 below deliberately extends application and follow-up access to Trainers within the assigned-batch or explicit Admin-grant scope; company and job-opening management remains Admin/Recruiter-only.

## Validation note

The TypeScript/TSX parser check completed without syntax diagnostics for all source and test files. A full dependency-backed typecheck, lint and Next.js build could not be run in this environment because dependencies are not installed and the package registry was unavailable during the earlier install attempt. Run the commands in README after `npm install`.


# Patch 03 — Mongoose duplicate index and MongoDB index specification conflict

## Reported errors

- `MongoServerError: IndexKeySpecsConflict` for `tenantId_1_code_1` on the `batches` collection.
- Mongoose warning for duplicate `{ tenantId: 1, createdAt: -1 }` schema index.
- `/api/setup` returned HTTP 500 because database initialization failed during index creation.

## Root cause

- The `Batch` Mongoose model already declared the unique `{ tenantId: 1, code: 1 }` index. `ensureIndexes()` attempted to create the same key pattern again through the native collection API, but added a `partialFilterExpression`. MongoDB derives the same index name from the key pattern and rejects the conflicting index specification.
- The shared `tenantModel()` helper already declared `{ tenantId: 1, createdAt: -1 }` for every tenant-owned model. `AuditLog` declared that exact index a second time.

## Changes

- Removed the duplicate native `batches` index creation. The unique index is managed by the `Batch` Mongoose schema.
- Removed redundant native creation of the `candidateJourneys` and `candidateShareAccessLogs` compound indexes because those are declared by their Mongoose models.
- Kept the `candidateShareAccessLogs` TTL index and the `rateLimits` / `systemLocks` operational indexes.
- Removed the redundant `AuditLog` index declaration; the shared tenant model helper remains the single source of truth.

## Apply and verify

Replace the two updated source files (or use this complete patch ZIP), stop and restart the Next.js dev server, then retry `/setup`.

```bash
npm run dev
```

The change prevents the startup code from requesting a second, conflicting index specification. It does not drop or recreate existing database indexes. A live MongoDB integration check and full dependency-backed build were not run in this environment; verify the startup path against your configured database after applying the patch.


# Patch 04 — Recruitment RBAC, Trainer candidate scope and application follow-ups

## Authorization

- Preserved the existing persisted role names and `TENANT_ADMIN` → `ADMIN` request normalization.
- Admin retains tenant-wide oversight; Recruiter retains recruitment management. Trainer receives application and follow-up access only for candidate journeys enrolled in the Trainer's assigned active/upcoming batches or explicitly granted by an Admin.
- Company and job-opening maintenance stays Admin/Recruiter-only. Trainer receives only safe lookup fields for open roles.
- Added Admin-only candidate access grants with reason, optional expiry, grantor audit data and immediate revocation on subsequent API requests.
- Tightened Trainer candidate responses so they expose only the candidate journeys inside the Trainer's authorized scope, and added explicit allowlists for Trainer company/job-opening detail responses.

## Recruitment workflow

- Extended each application with company/role/experience and batch snapshots, follow-up date/owner/notes, structured rejection reason and employer feedback, withdrawal reason, on-hold reason, and separate internal notes.
- Added tenant-scoped application activity history and a paged overdue/upcoming follow-up tracker.
- Added application history detail navigation. Candidate share DTOs remain separate from internal recruitment notes and feedback.
- Kept legacy `INTERVIEW` and `OFFERED` status values available so older records remain editable.

## Database and operations

- Added indexes for Trainer assignment lookup, candidate access grants, application status/follow-up queues and application activity history.
- Added bounded MongoDB connection-pool environment settings and documented per-instance connection budgeting.
- Updated the MongoDB-backed fixed-window limiter to hash caller keys and safely handle concurrent upsert races.
- Added production HSTS and maintained the existing security response headers. Added `.env.example` placeholders and security/scalability rollout notes. The uploaded `.env` is intentionally not included in the updated archive.

## Verification limits

- TypeScript/TSX syntax parsing completed with zero syntax diagnostics across 100 source files.
- A full typecheck/build/lint/test run could not be completed because this environment could not resolve the npm package registry and dependencies are not installed. No production load test or live MongoDB integration test was performed. Run the full checks and verify index creation against a backed-up staging database before deployment.

# Patch 04 — Application creation ObjectId typing

## Fixed

- The job-opening lookup during application creation now converts and validates `data.jobOpeningId` with the existing `requireObjectId()` helper before passing it to MongoDB.
- Invalid values are rejected with the existing controlled HTTP 400 validation path; tenant and OPEN-status filters are unchanged.

## File changed

- `src/lib/services/resources.ts`

## Verification

- Source change inspected.
- Full `npm run typecheck` could not be completed in the packaging environment because `npm ci` did not finish (npm registry/dependency install timed out).


# Patch 05 — Recruitment lifecycle completion and PF service dates

## Candidate employment and PF service records

- Added **PF DOJ** and **PF DOE** to every employment-history/service record, independent of the regular employment start/end dates.
- Added validation for date format and PF DOE not preceding PF DOJ.
- Kept the dates on the employer-specific record instead of storing one candidate-wide PF service period.
- Displayed service-wise PF dates on Admin and Recruiter candidate profiles. Trainer DTOs continue to exclude them.
- Added PF DOJ/PF DOE columns to candidate Excel exports.

## Recruitment dashboard and pipeline reporting

- Added separate distinct-candidate and application counts. A candidate with multiple employer applications counts once in candidate metrics and once per application in application metrics.
- Added company relationship classification (employer, recruitment partner, or both), a tenant-scoped company-contact manager for HR/hiring-manager/recruitment-partner contacts, and vacancy counts on job openings (default one).
- Added candidate-level overall outcome, application-stage distribution, programme-wise pipeline, batch-wise pipeline, accepted-offer/placement metrics and rejection reasons.
- Kept outcomes scoped to each application. Rejecting one application does not globally reject the candidate or their other applications.

## Interview and offer-to-placement workflow

- New interview rounds are linked to an application and start in Scheduled status.
- Interview outcomes update only the linked application; interview rounds and their scorecards/feedback are shown on the application activity page.
- Accepting an offer requires the accepted CTC and joining date, then automatically creates or updates the linked placement record and links it back to the application.
- Confirming a joining or recording a placement drop updates the same linked application to Placed or Placement Dropped.
- Application detail now shows the linked offer/placement information alongside interview history and application audit activity.

## Follow-up ownership and state rules

- Admins and Recruiters can assign or reassign follow-ups to active Admin, Recruiter or Trainer staff in the same tenant.
- Added validated transition rules for application states and the one-way placement outcome lifecycle. Placement outcomes cannot be set directly from the application editor.
- Added an optimistic status check when automated workflow updates move an application, preventing silent overwrites when another request changes its status concurrently.

## Tests and verification

- Added unit tests for per-service PF date validation, legacy status normalization, application transition rules, interview outcome mapping and placement transitions.
- A TypeScript parser-only check completed with zero syntax diagnostics across 111 TypeScript/TSX files.
- A full `npm run typecheck`, test suite, lint and Next.js build could not be completed because the uploaded archive has no installed `node_modules`; the configured npm dependency install timed out in this environment.
- No live MongoDB integration test or production load test has been run. Run the full checks and verify these workflows against a backed-up staging database before deployment.

# Patch 06 — Enterprise recruitment follow-up command centre, PF service history and industry field consolidation

## Recruitment follow-up workflow

- Added a tenant-scoped `RecruitmentFollowUp` record for each employer touchpoint. Scheduling, completion and cancellation are separate immutable history events rather than overwriting one application-level reminder.
- Added owner assignment, communication channel, HR/contact person, outcome, notes, employer progress update, completion audit fields and optional next-follow-up scheduling.
- Added an enterprise follow-up command centre with overdue, upcoming, completed, cancelled and all views, date/owner/search filters, log-update and cancel actions.
- Completing a follow-up can optionally advance the linked application through validated stages (Resume Sent, Screening, Shortlisted, On Hold, Offer Received, Rejected or Withdrawn). On-hold, rejection and withdrawal updates require their corresponding reason fields; rejected/withdrawn applications cannot receive another scheduled follow-up. Interview scheduling, offer acceptance and placement continue through their dedicated workflows.
- Added downloadable CSV and XLSX follow-up reports with candidate, employer, role, application stage, contact, outcome, progress, assigned owner, scheduled/completed actors and cancellation details. CSV values are guarded against spreadsheet formula injection.
- Added an idempotent migration for legacy application-level `nextFollowUpAt` / `followUpNotes` values. The old fields remain in the database for compatibility; new follow-ups use the dedicated collection.

## Candidate PF service history

- The registration wizard now captures PF Member ID, PF DOJ and PF DOE per employer record, alongside the matching employment start/end dates. Multiple employers can have separate PF service records.
- Added PF service-history validation warnings for invalid PF calendar dates, PF DOE before PF DOJ, employer-period mismatches and overlapping PF service periods. These PF anomalies are retained and do not block registration; employment start/end dates remain validated.
- PF Member IDs remain encrypted at rest and masked in Admin views; UAN remains candidate-level and encrypted.

## Industry field consolidation

- Removed duplicate industry inputs from Programme, Batch, Company and Job Opening records and their write schemas. Candidate desired industry remains the central field and continues to appear on candidate profile, reports and dashboard views.
- Historical stored values are not destructively removed.

## Migration and verification

Run migrations against a backed-up staging database, after confirming the tenant backfill is complete:

```bash
npm run migrate:tenants
npm run migrate:recruitment-follow-ups
```

- The follow-up migration is idempotent and reports skipped legacy rows. Legacy reminders linked to applications that already have final outcomes are migrated as cancelled, rather than reactivated. Inspect the counts before proceeding.
- A TypeScript parser pass completed with zero syntax diagnostics across 118 TypeScript/TSX files. Full typecheck, unit tests, lint and build remain unverified because the dependency install in this environment could not download required packages from the npm registry.
- No live MongoDB integration test has been run. Test follow-up creation/completion/retry-like duplicate protection, downloads, Trainer tenant visibility, PF form submissions and date validation against a backed-up staging database before production.


## 2026-11-23 follow-up / PF / lint hardening

- PF date strings and PF service-period anomalies are retained as profile data-quality warnings, not registration blockers. Employment dates remain validated. The candidate profile recalculates warnings for legacy records that do not already have saved warning snapshots.
- Updated PF validation tests to assert that malformed PF calendar dates, PF date-order mismatches, employer-period mismatches, missing PF joining dates and overlapping services are retained and surfaced for review.
- Replaced initial effect calls that invoked state-mutating loaders with direct asynchronous fetch/commit effects in the 17 ESLint-reported components. No blanket ESLint suppressions were added.
- Batch follow-up scheduling supports explicit select-all for up to 1,000 active applications in a batch; the batch's active responsible trainer is used as the default owner. If no trainer is assigned, the scheduler owns the follow-up unless another active team member is selected.
- Recruitment application lists now resolve batch membership through the linked candidate journey. Follow-up scheduling, reports and dashboard batch pipelines use that effective batch even where older applications do not carry a denormalized `batchId`.
- Batch detail candidate selection pages through up to 10,000 candidates, rather than silently limiting the enrolment picker to the first 100 records. It only offers active journeys not already enrolled in another batch, caps selection at remaining capacity, and the enrollment API accepts up to 1,000 candidates per request. Candidate list expansion is limited to Admin users; Trainer candidate visibility remains scoped by the server to assigned journeys.
- Ending a batch enrolment now clears the candidate journey's current `batchId` only when no other active enrolment exists. This prevents former cohort members from remaining in the batch follow-up selector while preserving their historical enrollment records and follow-up snapshots.
- Follow-up rows now display batch and responsible trainer. The recruitment dashboard includes trainer accountability and overdue/upcoming follow-up counts in each batch pipeline row.
- Scheduling skips applications that already have an open scheduled follow-up; completing a follow-up preserves batch and trainer context when it schedules the next event.
- Added follow-up chaining protection against creating a second open scheduled follow-up for the same application.
- Source syntax parsing completed with zero diagnostics for all 117 TypeScript/TSX files after the latest changes. Full ESLint/typecheck/test/build execution remains pending dependency installation in this environment.
