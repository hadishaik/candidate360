import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { audit } from "@/lib/services/audit";
import { assertTrainerOwnsBatch } from "@/lib/services/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await ensureIndexes();
    const user = await requireUser(["ADMIN", "TRAINER"]);
    const { id } = await params;
    if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid batch ID.");
    const db = await getDb();
    if (user.role === "TRAINER") await assertTrainerOwnsBatch(user, id);
    const rows = await db.collection("batchEnrollments").aggregate([
      { $match: { tenantId: new ObjectId(user.tenantId), batchId: new ObjectId(id), status: "ACTIVE" } },
      { $lookup: { from: "candidateJourneys", let: { journeyId: "$candidateJourneyId" }, pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$journeyId"] }, tenantId: new ObjectId(user.tenantId) } }], as: "journey" } },
      { $unwind: "$journey" },
      { $lookup: { from: "candidates", let: { candidateId: "$journey.candidateId" }, pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$candidateId"] }, tenantId: new ObjectId(user.tenantId) } }], as: "candidate" } },
      { $unwind: "$candidate" },
      { $project: { _id: 1, enrolledAt: 1, journeyId: "$journey._id", candidateId: "$candidate._id", fullName: "$candidate.fullName", email: { $cond: [{ $eq: [user.role, "ADMIN"] }, "$candidate.primaryEmail", ""] }, currentStage: "$journey.currentStage", journeyCompletionPercentage: "$journey.journeyCompletionPercentage" } },
    ]).toArray();
    return NextResponse.json({ items: rows.map((r) => ({ ...r, _id: String(r._id), journeyId: String(r.journeyId), candidateId: String(r.candidateId) })) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser(["ADMIN"]);
    const { id } = await params;
    if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid batch ID.");
    const body = await readJson(request) as { candidateJourneyIds?: string[] };
    const ids = Array.isArray(body.candidateJourneyIds) ? [...new Set(body.candidateJourneyIds)] : [];
    if (!ids.length || ids.length > 1000) throw new HttpError(400, "Select between 1 and 1,000 candidate journeys.");
    if (ids.some((value) => !ObjectId.isValid(value))) throw new HttpError(400, "One or more candidate journey IDs are invalid.");
    const db = await getDb();
    const batch = await db.collection("batches").findOne({ _id: new ObjectId(id), tenantId: new ObjectId(user.tenantId), status: { $in: ["DRAFT", "UPCOMING", "ACTIVE"] } });
    if (!batch) throw new HttpError(404, "An enrolment-eligible batch was not found.");
    const journeys = await db.collection("candidateJourneys").find({ tenantId: new ObjectId(user.tenantId), _id: { $in: ids.map((v) => new ObjectId(v)) }, status: "ACTIVE" }).toArray();
    if (journeys.length !== ids.length) throw new HttpError(400, "One or more candidate journeys do not exist or are inactive.");
    const alreadyEnrolled = await db.collection("batchEnrollments").find({ tenantId: new ObjectId(user.tenantId), candidateJourneyId: { $in: ids.map((v) => new ObjectId(v)) }, status: "ACTIVE" }).toArray();
    const alreadyIds = new Set(alreadyEnrolled.map((e) => String(e.candidateJourneyId)));
    const newIds = ids.filter((value) => !alreadyIds.has(value));
    if (!newIds.length) throw new HttpError(409, "All selected candidates are already enrolled in an active batch.");
    const now = new Date();
    const reservation = await db.collection("batches").findOneAndUpdate(
      { _id: new ObjectId(id), tenantId: new ObjectId(user.tenantId), $expr: { $lte: [{ $add: [{ $ifNull: ["$enrolledCount", 0] }, newIds.length] }, "$capacity"] } },
      { $inc: { enrolledCount: newIds.length }, $set: { updatedAt: now } },
      { returnDocument: "after" },
    );
    if (!reservation) throw new HttpError(409, "Batch capacity would be exceeded.");
    try {
      await db.collection("batchEnrollments").insertMany(newIds.map((journeyId) => ({ tenantId: new ObjectId(user.tenantId), batchId: new ObjectId(id), candidateJourneyId: new ObjectId(journeyId), status: "ACTIVE", enrolledAt: now, enrolledBy: new ObjectId(user.id) })));
      await db.collection("candidateJourneys").updateMany({ tenantId: new ObjectId(user.tenantId), _id: { $in: newIds.map((v) => new ObjectId(v)) } }, { $set: { batchId: new ObjectId(id), programmeId: batch.programmeId, updatedAt: now } });
    } catch (error) {
      await db.collection("batches").updateOne({ _id: new ObjectId(id), tenantId: new ObjectId(user.tenantId) }, { $inc: { enrolledCount: -newIds.length } });
      if (error && typeof error === "object" && "code" in error && (error as { code: number }).code === 11000) throw new HttpError(409, "At least one selected candidate already has an active batch enrolment.");
      throw error;
    }
    await audit({ tenantId: user.tenantId, actorId: user.id, action: "BULK_ENROL", entityType: "batch", entityId: id, summary: `Enrolled ${newIds.length} candidate(s) in a batch.` });
    return NextResponse.json({ success: true, enrolled: newIds.length, skipped: ids.length - newIds.length }, { status: 201 });
  } catch (error) { return jsonError(error); }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser(["ADMIN"]);
    const { id } = await params;
    const enrollmentId = new URL(request.url).searchParams.get("enrollmentId");
    if (!ObjectId.isValid(id) || !enrollmentId || !ObjectId.isValid(enrollmentId)) throw new HttpError(400, "Invalid batch or enrollment ID.");
    const db = await getDb();
    const enrollment = await db.collection("batchEnrollments").findOne({ _id: new ObjectId(enrollmentId), tenantId: new ObjectId(user.tenantId), batchId: new ObjectId(id), status: "ACTIVE" }, { projection: { candidateJourneyId: 1 } });
    if (!enrollment) throw new HttpError(404, "Active enrolment not found.");
    const endedAt = new Date();
    const result = await db.collection("batchEnrollments").updateOne({ _id: new ObjectId(enrollmentId), tenantId: new ObjectId(user.tenantId), batchId: new ObjectId(id), status: "ACTIVE" }, { $set: { status: "ENDED", endedAt, endedBy: new ObjectId(user.id) } });
    if (!result.modifiedCount) throw new HttpError(409, "This enrolment has already been updated. Refresh and try again.");
    await db.collection("batches").updateOne({ _id: new ObjectId(id), tenantId: new ObjectId(user.tenantId), enrolledCount: { $gt: 0 } }, { $inc: { enrolledCount: -1 } });
    const remainingActiveEnrollments = await db.collection("batchEnrollments").countDocuments({ tenantId: new ObjectId(user.tenantId), candidateJourneyId: enrollment.candidateJourneyId, status: "ACTIVE" });
    if (!remainingActiveEnrollments) {
      await db.collection("candidateJourneys").updateOne(
        { _id: enrollment.candidateJourneyId, tenantId: new ObjectId(user.tenantId), batchId: new ObjectId(id) },
        { $unset: { batchId: "" }, $set: { updatedAt: endedAt } },
      );
    }
    await audit({ tenantId: user.tenantId, actorId: user.id, action: "END_ENROLMENT", entityType: "batch", entityId: id, summary: "Ended a candidate's batch enrolment." });
    return NextResponse.json({ success: true });
  } catch (error) { return jsonError(error); }
}
