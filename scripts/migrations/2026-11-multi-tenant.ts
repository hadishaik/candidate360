import { ensureDefaultTenant, ensureIndexes, getDb } from "../../src/lib/db/mongodb";
import { ObjectId } from "mongodb";

const tenantCollections = ["users", "candidates", "candidateJourneys", "programmes", "batches", "batchEnrollments", "batchTrainerAssignments", "trainingSessions", "attendance", "assessments", "assessmentResults", "companies", "jobOpenings", "applications", "applicationActivities", "recruitmentFollowUps", "interviews", "placements", "candidateActivities", "candidateShareLinks", "candidateShareAccessLogs", "appConfigOptions", "auditLogs", "candidateDocuments"];
async function main() {
  const tenant = await ensureDefaultTenant(); const tenantId = new ObjectId(String(tenant._id)); const db = await getDb();
  console.log(`Backfilling legacy records to tenant ${tenant.name} (${tenantId}).`);
  for (const name of tenantCollections) {
    const result = await db.collection(name).updateMany({ tenantId: { $exists: false }, ...(name === "users" ? { role: { $ne: "SUPER_ADMIN" } } : {}) }, { $set: { tenantId } });
    console.log(`${name}: ${result.modifiedCount} records assigned.`);
  }
  const legacyCandidates = db.collection("candidates");
  const proxyPhoneCount = await legacyCandidates.countDocuments({ proxyPhone: { $exists: true } });
  const proxyEmailCount = await legacyCandidates.countDocuments({ proxyEmail: { $exists: true } });
  await legacyCandidates.updateMany({ proxyPhone: { $exists: true } }, [{ $set: { secondaryPhone: { $ifNull: ["$secondaryPhone", "$proxyPhone"] } } }, { $unset: ["proxyPhone"] }]);
  await legacyCandidates.updateMany({ proxyEmail: { $exists: true } }, [{ $set: { secondaryEmail: { $ifNull: ["$secondaryEmail", "$proxyEmail"] } } }, { $unset: ["proxyEmail"] }]);
  console.log(`Renamed legacy contact fields: ${proxyPhoneCount} proxy phone and ${proxyEmailCount} proxy email records.`);
  // Remove legacy global unique indexes that prevent otherwise-valid values in separate tenants.
  for (const [collection, indexName] of [["users", "email_1"], ["candidates", "primaryEmail_1"], ["programmes", "code_1"], ["batches", "code_1"], ["appConfigOptions", "category_1_key_1"], ["candidateJourneys", "candidateId_1"], ["batchEnrollments", "candidateJourneyId_1"], ["batchTrainerAssignments", "batchId_1"], ["attendance", "sessionId_1_candidateJourneyId_1"], ["assessmentResults", "assessmentId_1_candidateJourneyId_1"]] as const) {
    await db.collection(collection).dropIndex(indexName).catch(() => undefined);
  }
  await ensureIndexes();
  console.log("Tenant backfill complete. Legacy global unique indexes were replaced by tenant-scoped indexes where configured.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
