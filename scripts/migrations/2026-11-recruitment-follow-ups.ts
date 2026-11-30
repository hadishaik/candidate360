import { ObjectId } from "mongodb";
import { loadEnvConfig } from "@next/env";

// Read the project's .env files before the database module captures MONGODB_URI.
loadEnvConfig(process.cwd());
const { ensureIndexes, getDb } = await import("../../src/lib/db/mongodb");

function asObjectId(value: unknown): ObjectId | null {
  if (value instanceof ObjectId) return value;
  if (typeof value === "string" && ObjectId.isValid(value)) return new ObjectId(value);
  return null;
}

function asDate(value: unknown): Date | null {
  const date = value instanceof Date ? value : value ? new Date(String(value)) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

async function main() {
  await ensureIndexes();
  const db = await getDb();
  const applications = db.collection("applications");
  const followUps = db.collection("recruitmentFollowUps");
  const cursor = applications.find({
    tenantId: { $exists: true },
    nextFollowUpAt: { $exists: true, $ne: null },
  });

  let migrated = 0;
  let alreadyMigrated = 0;
  let skipped = 0;

  for await (const application of cursor) {
    const applicationId = application._id as ObjectId;
    const tenantId = asObjectId(application.tenantId);
    const scheduledAt = asDate(application.nextFollowUpAt);
    const journeyId = asObjectId(application.candidateJourneyId);
    const jobOpeningId = asObjectId(application.jobOpeningId);
    if (!tenantId || !scheduledAt || !journeyId || !jobOpeningId) {
      skipped += 1;
      console.warn(`Skipped application ${String(applicationId)}: missing tenant, valid date, journey or job opening.`);
      continue;
    }

    const journey = await db.collection("candidateJourneys").findOne(
      { _id: journeyId, tenantId },
      { projection: { candidateId: 1, batchId: 1 } },
    );
    const batchId = asObjectId(application.batchId) || asObjectId(journey?.batchId);
    const batch = batchId
      ? await db.collection("batches").findOne(
          { _id: batchId, tenantId },
          { projection: { name: 1, code: 1, responsibleTrainerId: 1 } },
        )
      : null;
    const responsibleTrainerId = asObjectId(batch?.responsibleTrainerId);
    const ownerId =
      asObjectId(application.followUpOwnerId) ||
      responsibleTrainerId ||
      asObjectId(application.recruiterId);
    const actorId = asObjectId(application.updatedBy) || asObjectId(application.createdBy);
    const createdAt = asDate(application.updatedAt) || asDate(application.createdAt) || new Date();

    const prior = await followUps.findOne(
      { tenantId, legacyApplicationId: applicationId },
      { projection: { _id: 1, ownerId: 1 } },
    );
    if (prior) {
      if (batchId && batch) {
        await followUps.updateOne(
          { tenantId, legacyApplicationId: applicationId },
          {
            $set: {
              batchId,
              batchName: String(batch.name || "Batch"),
              batchCode: String(batch.code || ""),
              ...(responsibleTrainerId ? { responsibleTrainerId } : {}),
              ...(!prior.ownerId && ownerId ? { ownerId } : {}),
            },
          },
        );
      }
      alreadyMigrated += 1;
      continue;
    }

    const candidateId = asObjectId(application.candidateId) || asObjectId(journey?.candidateId);
    if (!candidateId) {
      skipped += 1;
      console.warn(`Skipped application ${String(applicationId)}: candidate could not be resolved.`);
      continue;
    }

    const applicationStatus = String(application.status || "APPLIED");
    const alreadyFinal = ["REJECTED", "WITHDRAWN", "CLOSED", "OFFER_ACCEPTED", "PLACED", "PLACEMENT_DROPPED"].includes(applicationStatus);
    const migratedAt = new Date();

    await followUps.insertOne({
      tenantId,
      applicationId,
      legacyApplicationId: applicationId,
      ...(batchId && batch ? { batchId, batchName: String(batch.name || "Batch"), batchCode: String(batch.code || ""), ...(responsibleTrainerId ? { responsibleTrainerId } : {}) } : {}),
      candidateJourneyId: journeyId,
      candidateId,
      jobOpeningId,
      companyName: String(application.companyName || "Company"),
      roleTitle: String(application.roleTitle || "Role"),
      applicationStatusSnapshot: applicationStatus,
      scheduledAt,
      status: alreadyFinal ? "CANCELLED" : "SCHEDULED",
      ...(alreadyFinal ? {
        cancelledAt: migratedAt,
        cancelReason: "Migrated as cancelled because the application already had a final outcome.",
      } : {}),
      notes: String(application.followUpNotes || ""),
      ...(ownerId ? { ownerId } : {}),
      ...(actorId ? { createdBy: actorId } : {}),
      source: "LEGACY_APPLICATION_FOLLOW_UP",
      createdAt,
      updatedAt: createdAt,
    });
    migrated += 1;
  }

  // Backfill batch snapshots for follow-ups that were created before batch grouping was introduced.
  const historical = await followUps.find({ tenantId: { $exists: true }, batchId: { $exists: false }, applicationId: { $exists: true } }).toArray();
  let batchBackfilled = 0;
  for (const row of historical) {
    const tenantId = asObjectId(row.tenantId);
    const applicationId = asObjectId(row.applicationId);
    if (!tenantId || !applicationId) continue;
    const application = await applications.findOne({ _id: applicationId, tenantId }, { projection: { batchId: 1, candidateJourneyId: 1 } });
    const journeyId = asObjectId(application?.candidateJourneyId);
    const journey = journeyId
      ? await db.collection("candidateJourneys").findOne({ _id: journeyId, tenantId }, { projection: { batchId: 1 } })
      : null;
    const batchId = asObjectId(application?.batchId) || asObjectId(journey?.batchId);
    if (!batchId) continue;
    const batch = await db.collection("batches").findOne({ _id: batchId, tenantId }, { projection: { name: 1, code: 1, responsibleTrainerId: 1 } });
    if (!batch) continue;
    const responsibleTrainerId = asObjectId(batch.responsibleTrainerId);
    await followUps.updateOne({ _id: row._id, tenantId }, { $set: { batchId, batchName: String(batch.name || "Batch"), batchCode: String(batch.code || ""), ...(responsibleTrainerId ? { responsibleTrainerId } : {}), ...(row.ownerId ? {} : responsibleTrainerId ? { ownerId: responsibleTrainerId } : {}) } });
    batchBackfilled += 1;
  }

  console.log(`Legacy follow-up migration finished. Migrated: ${migrated}; already migrated: ${alreadyMigrated}; batch snapshots backfilled: ${batchBackfilled}; skipped: ${skipped}.`);
}

main().catch((error) => {
  console.error("Recruitment follow-up migration failed.", error);
  process.exitCode = 1;
});
