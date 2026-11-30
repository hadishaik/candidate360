import mongoose from "mongoose";
import type { Db } from "mongodb";
import {
  Tenant,
  User,
  Candidate,
  CandidateJourney,
  Programme,
  Batch,
  Interview,
  ShareLink,
  AuditLog,
  SubscriptionUsage,
  TenantConfig,
  DocumentRecord,
  BatchEnrollment,
  BatchTrainerAssignment,
  CandidateAccessGrant,
  TrainingSession,
  Attendance,
  Assessment,
  AssessmentResult,
  Company,
  CompanyContact,
  JobOpening,
  Application,
  ApplicationActivity,
  RecruitmentFollowUp,
  Placement,
  CandidateActivity,
  ShareAccessLog,
   GoogleDriveIntegration,
   TrainingRecordingDistribution
} from "@/lib/db/models";

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB || "yi_candidate360";

function boundedIntegerEnv(name: string, fallback: number, min: number, max: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
}
if (!uri && process.env.NODE_ENV !== "test")
  console.warn(
    "MONGODB_URI is not configured. Database-backed features will be unavailable.",
  );
type Cache = { promise: Promise<typeof mongoose> | null };
const globalCache = globalThis as typeof globalThis & {
  __mongooseCache?: Cache;
};
const cache = (globalCache.__mongooseCache ??= { promise: null });

export async function connectMongoose() {
  if (!uri)
    throw new Error(
      "Database is not configured. Set MONGODB_URI in .env.local.",
    );
  if (mongoose.connection.readyState === 1) return mongoose;
  if (!cache.promise)
    cache.promise = mongoose
      .connect(uri, {
        dbName,
        // These are per application instance. Tune with the total replica count
        // and Atlas connection limit; never scale pool size without that calculation.
        maxPoolSize: boundedIntegerEnv("MONGODB_MAX_POOL_SIZE", 10, 5, 100),
        minPoolSize: boundedIntegerEnv("MONGODB_MIN_POOL_SIZE", 0, 0, 20),
        maxIdleTimeMS: boundedIntegerEnv("MONGODB_MAX_IDLE_TIME_MS", 60_000, 10_000, 300_000),
        serverSelectionTimeoutMS: boundedIntegerEnv("MONGODB_SERVER_SELECTION_TIMEOUT_MS", 10_000, 2_000, 30_000),
        waitQueueTimeoutMS: boundedIntegerEnv("MONGODB_WAIT_QUEUE_TIMEOUT_MS", 10_000, 1_000, 60_000),
        maxConnecting: boundedIntegerEnv("MONGODB_MAX_CONNECTING", 2, 1, 10),
        appName: "yi-candidate360",
      })
      .catch((error) => {
        cache.promise = null;
        throw error;
      });
  return cache.promise;
}

// Compatibility bridge: legacy services still use the MongoDB driver's collection API.
// Connection ownership, model definitions, schema validation and new domain models are Mongoose-managed.
// Migrate remaining legacy collection operations to the exported models before removing this bridge.
export async function getDb(): Promise<Db> {
  await connectMongoose();
  if (!mongoose.connection.db)
    throw new Error("Mongoose database connection is not ready.");
  return mongoose.connection.db as unknown as Db;
}

let indexesReady: Promise<void> | null = null;
export async function ensureIndexes(): Promise<void> {
  if (!indexesReady)
    indexesReady = (async () => {
      await connectMongoose();
      const models = [
        Tenant,
        User,
        Candidate,
        CandidateJourney,
        Programme,
        Batch,
        Interview,
        ShareLink,
        AuditLog,
        SubscriptionUsage,
        TenantConfig,
        DocumentRecord,
        BatchEnrollment,
        BatchTrainerAssignment,
        CandidateAccessGrant,
        TrainingSession,
        Attendance,
        Assessment,
        AssessmentResult,
        Company,
        CompanyContact,
        JobOpening,
        Application,
        ApplicationActivity,
        RecruitmentFollowUp,
        Placement,
        CandidateActivity,
        ShareAccessLog,
        GoogleDriveIntegration,
        TrainingRecordingDistribution
      ];
      await Promise.all(
        models.map((model) => model.createCollection().catch(() => undefined)),
      );
      const db = await getDb();
      const tenantCollections = [
        "users",
        "candidates",
        "candidateJourneys",
        "programmes",
        "batches",
        "batchEnrollments",
        "batchTrainerAssignments",
        "candidateAccessGrants",
        "trainingSessions",
        "attendance",
        "assessments",
        "assessmentResults",
        "companies",
        "companyContacts",
        "jobOpenings",
        "applications",
        "applicationActivities",
        "recruitmentFollowUps",
        "interviews",
        "placements",
        "candidateActivities",
        "candidateShareLinks",
        "candidateShareAccessLogs",
        "auditLogs",
        "candidateDocuments",
        "appConfigOptions",
        "trainingRecordingDistributions",
      ];
      const legacyCounts = await Promise.all(
        tenantCollections.map((name) =>
          db
            .collection(name)
            .countDocuments({
              tenantId: { $exists: false },
              ...(name === "users" ? { role: { $ne: "SUPER_ADMIN" } } : {}),
            }),
        ),
      );
      const hasUnscopedLegacyData = legacyCounts.some((count) => count > 0);
      if (!hasUnscopedLegacyData)
        await Promise.all(models.map((model) => model.createIndexes()));
      else
        console.warn(
          "Tenant-scoped Mongoose indexes were deferred because legacy records still need tenantId backfill. Run npm run migrate:tenants, then restart the application.",
        );
      // Tenant-domain indexes are declared by their Mongoose models and created above.
      // Do not recreate them through the native collection API: MongoDB index names are
      // derived from the key pattern, so a second declaration with different options
      // (for example, a partialFilterExpression) produces IndexKeySpecsConflict.
      // The following two collections are infrastructure collections without domain
      // Mongoose models, so their operational indexes remain managed here.
      await Promise.all([
        db
          .collection("rateLimits")
          .createIndex({ key: 1, bucket: 1 }, { unique: true }),
        db
          .collection("rateLimits")
          .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        db
          .collection("systemLocks")
          .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      ]);
    })().catch((error) => {
      indexesReady = null;
      throw error;
    });
  await indexesReady;
}

export async function ensureDefaultTenant() {
  await connectMongoose();
  let tenant = await Tenant.findOne({ slug: "yi-consultations" });
  if (!tenant)
    tenant = await Tenant.create({
      name: "YI Consultations",
      slug: "yi-consultations",
      status: "ACTIVE",
      timezone: "Asia/Kolkata",
      currency: "INR",
    });
  return tenant;
}
