import { ObjectId } from "mongodb";
import { getDb } from "@/lib/db/mongodb";
import { HttpError } from "@/lib/security/http";
import type { CurrentUser } from "@/lib/authz";

const ACTIVE_BATCH_STATUSES = ["ACTIVE", "UPCOMING"] as const;

export async function getTrainerBatchIds(user: CurrentUser): Promise<ObjectId[]> {
  if (user.role !== "TRAINER" || !ObjectId.isValid(user.tenantId)) return [];

  const db = await getDb();
  const tenantId = new ObjectId(user.tenantId);
  const trainerId = new ObjectId(user.id);
  const [assignments, legacy] = await Promise.all([
    db.collection("batchTrainerAssignments").find(
      { tenantId, trainerId, status: "ACTIVE" },
      { projection: { batchId: 1 } },
    ).toArray(),
    db.collection("batches").find(
      {
        tenantId,
        responsibleTrainerId: { $in: [user.id, trainerId] },
        status: { $in: ACTIVE_BATCH_STATUSES },
      },
      { projection: { _id: 1 } },
    ).toArray(),
  ]);

  const ids = [
    ...assignments.map((item) => item.batchId as ObjectId),
    ...legacy.map((item) => item._id as ObjectId),
  ].filter((id) => id instanceof ObjectId);
  if (!ids.length) return [];

  const active = await db.collection("batches").find(
    {
      _id: { $in: [...new Map(ids.map((id) => [id.toString(), id])).values()] },
      tenantId,
      status: { $in: ACTIVE_BATCH_STATUSES },
    },
    { projection: { _id: 1 } },
  ).toArray();
  return active.map((item) => item._id as ObjectId);
}

export async function assertTrainerOwnsBatch(
  user: CurrentUser,
  batchId: string,
): Promise<void> {
  if (user.role === "ADMIN") return;
  if (user.role !== "TRAINER")
    throw new HttpError(403, "Trainer batch access is required.");
  if (!ObjectId.isValid(batchId)) throw new HttpError(400, "Invalid batch ID.");
  const ids = await getTrainerBatchIds(user);
  if (!ids.some((id) => id.toString() === batchId))
    throw new HttpError(403, "This batch is not assigned to you.");
}

/** Active journeys in assigned batches plus active journeys explicitly granted by an Admin. */
export async function getTrainerCandidateJourneyIds(
  user: CurrentUser,
): Promise<ObjectId[]> {
  if (user.role !== "TRAINER" || !ObjectId.isValid(user.tenantId)) return [];

  const db = await getDb();
  const tenantId = new ObjectId(user.tenantId);
  const batchIds = await getTrainerBatchIds(user);
  const [enrollments, grants] = await Promise.all([
    batchIds.length
      ? db.collection("batchEnrollments").find(
          { tenantId, batchId: { $in: batchIds }, status: "ACTIVE" },
          { projection: { candidateJourneyId: 1 } },
        ).toArray()
      : Promise.resolve([]),
    db.collection("candidateAccessGrants").find(
      {
        tenantId,
        userId: new ObjectId(user.id),
        status: "ACTIVE",
        $or: [
          { expiresAt: { $exists: false } },
          { expiresAt: null },
          { expiresAt: { $gt: new Date() } },
        ],
      },
      { projection: { candidateId: 1 } },
    ).toArray(),
  ]);

  const enrolledJourneyIds = enrollments
    .map((item) => item.candidateJourneyId as ObjectId)
    .filter((id) => id instanceof ObjectId);
  const grantedCandidateIds = grants
    .map((item) => item.candidateId as ObjectId)
    .filter((id) => id instanceof ObjectId);
  const grantedJourneys = grantedCandidateIds.length
    ? await db.collection("candidateJourneys").find(
        {
          tenantId,
          candidateId: { $in: grantedCandidateIds },
          status: "ACTIVE",
        },
        { projection: { _id: 1 } },
      ).toArray()
    : [];

  const all = [...enrolledJourneyIds, ...grantedJourneys.map((item) => item._id as ObjectId)];
  const unique = [...new Map(all.map((id) => [id.toString(), id])).values()];
  if (!unique.length) return [];

  // Re-check tenant and journey state at the point of authorization. This avoids
  // trusting stale batchEnrolment or grant references after a transfer/archive.
  const journeys = await db.collection("candidateJourneys").find(
    { _id: { $in: unique }, tenantId, status: { $ne: "ARCHIVED" } },
    { projection: { _id: 1 } },
  ).toArray();
  return journeys.map((item) => item._id as ObjectId);
}

export async function getTrainerCandidateIds(user: CurrentUser): Promise<ObjectId[]> {
  const journeyIds = await getTrainerCandidateJourneyIds(user);
  if (!journeyIds.length) return [];
  const db = await getDb();
  const rows = await db.collection("candidateJourneys").find(
    { tenantId: new ObjectId(user.tenantId), _id: { $in: journeyIds } },
    { projection: { candidateId: 1 } },
  ).toArray();
  return [...new Map(
    rows
      .map((row) => row.candidateId as ObjectId)
      .filter((id) => id instanceof ObjectId)
      .map((id) => [id.toString(), id]),
  ).values()];
}

export async function assertTrainerOwnsCandidateJourney(
  user: CurrentUser,
  journeyId: string | ObjectId,
): Promise<void> {
  if (user.role === "ADMIN") return;
  if (user.role !== "TRAINER")
    throw new HttpError(403, "Trainer candidate access is required.");
  const value = journeyId instanceof ObjectId ? journeyId.toString() : journeyId;
  if (!ObjectId.isValid(value)) throw new HttpError(400, "Invalid candidate journey ID.");
  const allowed = await getTrainerCandidateJourneyIds(user);
  if (!allowed.some((id) => id.toString() === value))
    throw new HttpError(404, "Candidate journey not found or outside your assigned scope.");
}

export async function assertTrainerOwnsCandidate(
  user: CurrentUser,
  candidateId: string,
): Promise<void> {
  if (user.role === "ADMIN") return;
  if (user.role !== "TRAINER" || !ObjectId.isValid(candidateId))
    throw new HttpError(404, "Candidate not found.");
  const allowed = await getTrainerCandidateIds(user);
  if (!allowed.some((id) => id.toString() === candidateId))
    throw new HttpError(404, "Candidate not found.");
}
