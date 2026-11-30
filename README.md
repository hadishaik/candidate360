# YI Candidate360 — Phase 1

A full-stack Next.js application for candidate registration, career journeys, batch allocation, training, assessments, recruitment and placement tracking. This repository is the Phase 1 implementation baseline, built for educational/non-commercial evaluation using Vercel Hobby and MongoDB Atlas Free within their respective terms and quotas.

> **Important:** Use synthetic test data only in this free-tier evaluation environment. The code includes production-oriented controls, but this package has not been independently security-audited or load-tested and must not be treated as a certified production deployment.

## Technology

- Next.js 16 App Router, React 19 and TypeScript
- Tailwind CSS 4 and Ant Design 6
- MongoDB Atlas via the official MongoDB Node.js driver
- Auth.js credentials provider, bcrypt password hashing and database-revalidated roles
- Zod validation, MongoDB-backed fixed-window login throttling
- ExcelJS exports with spreadsheet formula-injection sanitisation
- Node.js runtime for database and Excel operations

## Included workflows

- One-time initial Admin setup; no public staff self-registration
- Admin-created Trainer accounts with forced password change at first sign-in
- Admin and Trainer dashboards with server-provided role context
- Candidate directory, six-step registration wizard and profile view/edit; the final submit reads preserved values from all wizard steps
- Persistent light/dark theme toggle, responsive aligned topbar, shared spacing and consistent empty/loading/error states
- Admin-managed application configuration for qualifications, specialisations, certificates, target job roles and key skills; Programmes remain full records in the Programmes module and are selectable in candidate journeys
- Optional EPFO/PF declaration; optional UAN/member ID encryption with AES-256-GCM
- Candidate profile separated from candidate journey, including Admin-created repeat journeys and retained journey history
- Four-stage journey tracking with weighted milestone completion
- Independent performance and job-readiness score fields (not assessed remains null)
- Programme management
- Batch management, optional single responsible trainer, trainer assignment history, capacity controls and individual/bulk enrolments
- Batch transfer history (end the prior active enrolment, then enrol in the new batch)
- Training sessions, attendance capture and assessment result entry
- Company and job-opening management for Admin/Recruiter roles; independent candidate applications and follow-up tracking for Admins, Recruiters and assigned-scope Trainers; interview and placement records
- High-entropy candidate progress share links, SHA-256 token hashes, optional expiry, revocation and access logging
- Admin-only filtered Excel export; excludes proxy contact information, PF identifiers and internal notes
- Admin-granted, expiring/revocable candidate-level Trainer access exceptions with audit logs
- Application status history, structured rejection/withdrawal/on-hold details, follow-up owner/date/notes and activity history
- Audit logs for important administrative and candidate actions

## Prerequisites

- Node.js 20.9+ (Node.js 22 LTS is recommended)
- npm 10+
- MongoDB Atlas project and database user
- GitHub account (for Vercel deployments)

## Run locally

1. Extract the ZIP and open a terminal in the project folder.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Copy `.env.example` to `.env.local` and set the environment variables.

   ```bash
   cp .env.example .env.local
   ```

4. Generate secrets:

   ```bash
   openssl rand -base64 32
   openssl rand -base64 32
   ```

   Use the first value for `AUTH_SECRET`. Use the second for `FIELD_ENCRYPTION_KEY` (it must decode to exactly 32 bytes).

5. Configure MongoDB:
   - Create a database user with a strong password and least-privilege access to the Candidate360 database.
   - Put the Atlas connection string in `MONGODB_URI`.
   - Set `MONGODB_DB=yi_candidate360`.
   - Ensure the Atlas network access list allows the current development host. For Vercel Hobby, outbound IPs are not a fixed allow-list; a broad Atlas network entry may be needed for this educational test deployment. This increases exposure, so use a strong database password, TLS, a dedicated database user and synthetic data only.

6. Start the development server:

   ```bash
   npm run dev
   ```

7. Open `http://localhost:3000`. When the database has no users, the one-time `/setup` page appears. Create the first Admin account. After that, setup is locked and staff self-registration is disabled.
8. Sign in and create Trainer accounts from **User Management**. Trainers must change the issued temporary password before accessing the workspace.

### Optional seed command

Set `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` and optionally `SEED_ADMIN_NAME` in `.env.local`, then run:

```bash
npm run seed
```

The seed script creates an Admin only when that email does not already exist. Without the optional variables, it leaves setup to `/setup`.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `MONGODB_URI` | Yes | MongoDB Atlas connection string |
| `MONGODB_DB` | No | Database name; defaults to `yi_candidate360` |
| `AUTH_SECRET` | Yes | Auth.js signing/encryption secret |
| `AUTH_URL` | Deployment | Canonical application URL for Auth.js |
| `APP_URL` | Yes for share links | Public application origin used in generated links |
| `FIELD_ENCRYPTION_KEY` | Required to store UAN/PF IDs | Base64-encoded 32-byte AES-256-GCM key |
| `SEED_ADMIN_EMAIL` | Optional | Admin seed account email |
| `SEED_ADMIN_PASSWORD` | Optional | Admin seed password |
| `SEED_ADMIN_NAME` | Optional | Admin seed display name |

Never commit `.env.local` or paste secrets into source files. Keep a secure backup of `FIELD_ENCRYPTION_KEY`; encrypted PF values cannot be recovered without that exact key.

## Vercel Hobby deployment (educational testing only)

1. Push the project to a private GitHub repository.
2. Import the repository in Vercel and select Next.js as the framework.
3. Add the environment variables above in the Vercel project settings for the Preview and/or Production environment.
4. Set `AUTH_URL` and `APP_URL` to the assigned `https://<project>.vercel.app` origin.
5. Keep `MONGODB_DB` consistent with the Atlas database.
6. The project config targets the Vercel Mumbai region (`bom1`) to reduce application-to-database latency when the Atlas cluster is also located nearby.
7. Deploy. Visit `/setup` once to create the initial Admin, or use the seed command locally before deploying.

Vercel Hobby is limited to personal/non-commercial use. If this becomes a real business/operational platform, change to a plan that permits commercial use and review the applicable Vercel limits. Function execution, request sizes, build resources and monthly quotas still apply. Large files should be uploaded directly to a dedicated file-storage provider rather than proxied through a Vercel Function.

## Data model / collections

The app creates indexes lazily on database-backed entry points. Main collections include:

- `users`, `rateLimits`, `systemLocks`
- `candidates`, `candidateJourneys`, `candidateActivities`, `auditLogs`
- `programmes`, `batches`, `batchEnrollments`, `batchTrainerAssignments`, `candidateAccessGrants`, `appConfigOptions`
- `trainingSessions`, `attendance`, `assessments`, `assessmentResults`
- `companies`, `jobOpenings`, `applications`, `applicationActivities`, `recruitmentFollowUps`, `interviews`, `placements`
- `candidateShareLinks`, `candidateShareAccessLogs`

Candidate profile identity and journey progress are separate records. One candidate can have multiple journey records over time, with one active journey at a time; Admin can start a new journey after the previous one is completed, placed on hold or withdrawn. Batch enrolments are history records; an active journey may have only one active batch enrolment at a time. A batch can have zero or one active responsible trainer.

## Security controls implemented

- Auth.js HTTP-only session cookies; 8-hour session max age
- Password hashing with bcrypt (12 rounds)
- Admin/Trainer roles are reloaded from MongoDB on protected server requests; suspended users are rejected
- Trainer data access is server-scoped to assigned active/upcoming batches and active enrolments; Admin-granted candidate exceptions are tenant-scoped, expiring/revocable and audited
- Trainers can create/update applications and follow-ups only for candidate journeys in their assigned batches or active Admin grants; company/job-opening maintenance remains Admin/Recruiter-only
- Same-origin checks on mutating JSON APIs; JSON content-type enforcement
- MongoDB-backed fixed-window login throttling
- Zod validation on write paths
- Sensitive PF identifiers use AES-256-GCM field encryption when supplied; encrypted values are never returned by candidate DTOs
- Public share links store only SHA-256 token hashes; raw tokens are shown once; regeneration revokes the prior active link
- Public share DTO is allow-listed and omits direct contact details, salary, proxy contacts, PF information and internal notes
- Standard Excel export excludes proxy details, PF identifiers and internal notes, sanitises formula-like cell values, and audits export actions
- Security response headers and `X-Powered-By` disabled

## API outline

- `GET/POST /api/resources/:resource` — list/create allow-listed resources
- `GET/PATCH/DELETE /api/resources/:resource/:id` — read/update/archive records
- `GET /api/dashboard` — role-scoped dashboard metrics
- `GET /api/config-options` — list application dropdown master data (authenticated)
- `POST /api/config-options` — add a dropdown option (Admin)
- `PATCH/DELETE /api/config-options/:id` — edit or disable a custom/default dropdown option (Admin)
- `POST /api/batches/:id/enrollments` — bulk enrol candidate journeys
- `GET/DELETE /api/batches/:id/enrollments` — view/end active enrolments
- `GET/POST /api/candidates/:id/access-grants` — Admin-only view/grant Trainer access to a candidate
- `DELETE /api/candidates/:id/access-grants/:grantId` — Admin-only revoke of a Trainer access grant
- `GET/POST /api/recruitment/follow-ups` — tenant-scoped follow-up queue and independent scheduled follow-up creation
- `PATCH /api/recruitment/follow-ups/:id` — complete/cancel a follow-up, capture employer communication and optionally advance a validated application stage
- `GET /api/exports/recruitment/follow-ups?format=xlsx|csv` — downloadable follow-up report with the same tenant/Trainer visibility controls
- `GET /api/recruitment/applications/:id/activity` — tenant-scoped application activity history with Trainer candidate scoping
- `POST /api/training/attendance` — record batch session attendance
- `POST /api/assessments/results` — record assessment results
- `POST /api/candidates/:id/journeys` — start a new journey for a returning candidate after the prior journey is closed
- `PATCH /api/journeys/:id` — update stage, milestone progress and scores
- `GET /api/share-links?candidateJourneyId=:id` — view share-link history (Admin)
- `POST /api/share-links` — create a candidate share link (Admin)
- `DELETE /api/share-links/:id` — revoke a link (Admin)
- `GET /api/exports/candidates` — filtered Excel export (Admin)
- `GET /api/health` — database health check

Resource names are allow-listed by the API; the browser cannot choose arbitrary MongoDB collections. Trainers see only active/upcoming batches assigned to them and their enrolled candidate journeys, plus candidates explicitly granted by an Admin. Trainers can manage applications and follow-ups only inside that scope. Company/job-opening master data, candidate registration, programme management, app configuration, user management, exports and placement administration remain restricted to Admin/Recruiter according to the role matrix. If a Trainer sees an empty candidate or batch list, an Admin must assign a batch and enrol candidates or grant the specific candidate exception; the application intentionally does not grant candidate registration to Trainers.

## UI and app configuration

- Use the topbar sun/moon control to switch between light and dark mode. The selection is saved in browser local storage.
- Admins can open **Settings → App configuration** to add, disable or reactivate candidate dropdown values for qualifications, specialisations, additional certificates, target job roles and key skills.
- Programmes are maintained under **Programmes** with a name, unique code, duration and status. Candidate desired industry is captured once on the candidate profile; programme, batch, company and job-opening records do not duplicate that field. Active programmes appear in the candidate registration Target programme selector and batch programme selector.
- Reference dropdowns in batches, training, recruitment and placement forms are loaded from live MongoDB-backed resources, rather than hard-coded sample values.
- Training forms wait for valid batch options. Admins need an active/upcoming batch; Trainers need a batch assigned to them.

## Quality checks

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Unit tests cover employment-period overlap handling, weighted journey completion and application configuration option categories/normalisation. Before any real deployment, add integration and end-to-end tests against a disposable database, validate backup/restore, run dependency and security scans, load-test the actual dataset, review role permissions and complete a security review.

## Recruitment authorization and follow-up behaviour

- `TENANT_ADMIN` continues to normalize to the existing `ADMIN` request role; persisted role names and current sign-in behaviour are preserved.
- Admins have tenant-wide recruitment oversight. Recruiters retain their existing tenant-wide recruitment workflow. Trainers see applications and follow-ups only for active journeys in their assigned active/upcoming batches or through an explicit Admin-granted candidate access exception.
- Admin candidate grants require an active Trainer account, can have an expiry, record the granting Admin and reason, and can be revoked. Access is checked server-side on each relevant request.
- Each application is a separate company/role relationship. Rejection requires a structured reason and employer feedback; withdrawal requires a reason; on-hold requires a reason and scheduled follow-up. Internal notes are not included in the public candidate share DTO.

## Known Phase 1 implementation boundaries

- Google Drive integration is represented as an external file-reference direction; Drive OAuth/upload integration is not included in this package.
- Performance and job-readiness scores are stored separately. Performance score can be entered through the journey workspace, while a programme-specific weighted assessment scoring engine and a job-readiness rubric still need to be configured before operational use.
- Candidate exports are capped at 10,000 candidate rows per request; narrow filters for larger datasets.
- Rate limiting is MongoDB-backed and appropriate for this low-volume educational build; globally distributed production traffic should use a dedicated shared rate-limit provider.
- No employer portal, candidate self-service login, AI matching, resume parsing, predictive analytics or advanced notification engine is included.
- No automated real-time WebSocket notifications; standard server requests and UI refreshes are used.
- Vercel Hobby quotas and function time limits apply; oversized exports and long-running jobs may need a background processing service on a suitable plan.

## Build verification note

The ZIP contains source code and dependency manifests, not `node_modules`. In the code-generation environment used to prepare this package, npm dependency installation timed out because the package registry could not be reached, so a full `npm run build` could not be completed here. Run the quality-check commands above after `npm install` in your environment and resolve any environment-specific dependency or TypeScript issues before deploying.

## Multi-tenant upgrade

See [`docs/MULTI_TENANT_UPGRADE.md`](docs/MULTI_TENANT_UPGRADE.md) for the Mongoose model layer, tenant migration command, Super Admin provisioning, deployment sequence, and remaining production integrations.
