import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { CandidateJourney } from "@/lib/db/models";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser, requirePermission } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { getTrainerCandidateIds } from "@/lib/services/permissions";
import { calculateJourneyCompletion } from "@/lib/utils/journey";
import { audit } from "@/lib/services/audit";
import { z } from "zod";

export const runtime = "nodejs";
const schema = z.object({ currentStage: z.string().trim().min(1).max(60).optional(), milestones: z.array(z.object({ key: z.string(), title: z.string(), weight: z.number().min(0).max(100), status: z.enum(["PENDING", "COMPLETED", "WAIVED", "NOT_APPLICABLE"]) })).max(100).optional(), performanceScore: z.number().min(0).max(100).nullable().optional(), jobReadinessScore: z.number().min(0).max(100).nullable().optional(), status: z.enum(["ACTIVE", "COMPLETED", "ON_HOLD", "WITHDRAWN"]).optional() });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser();
    requirePermission(user, "candidates:write");
    const { id } = await params;
    if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid journey ID.");
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Invalid journey update.");
    const db = await getDb();
    const tenant = await db.collection("tenants").findOne({ _id: new ObjectId(user.tenantId) }, { projection: { "configuration.candidateStages": 1 } });
    const configuredStages = tenant?.configuration?.candidateStages as { key?: string }[] | undefined;
    const allowedStages = configuredStages?.map(stage => stage.key).filter((key): key is string => Boolean(key)) || ["REGISTRATION_ASSESSMENT", "TRAINING_SKILL_DEVELOPMENT", "JOB_APPLICATIONS_INTERVIEWS", "OFFER_PLACEMENT"];
    if (parsed.data.currentStage && !allowedStages.includes(parsed.data.currentStage)) throw new HttpError(400, "The selected candidate stage is not configured for this tenant.");
    const journey = await db.collection("candidateJourneys").findOne({ _id: new ObjectId(id), tenantId: new ObjectId(user.tenantId) });
    if (!journey) throw new HttpError(404, "Candidate journey not found.");
    if (user.role === "TRAINER") {
      const candidateIds = await getTrainerCandidateIds(user);
      if (!candidateIds.some((candidateId) => candidateId.toString() === String(journey.candidateId))) throw new HttpError(403, "This candidate is outside your assigned batches.");
    }
    if (parsed.data.status === "ACTIVE") {
      const otherActive = await db.collection("candidateJourneys").findOne({ tenantId: new ObjectId(user.tenantId), candidateId: journey.candidateId, status: "ACTIVE", _id: { $ne: journey._id } }, { projection: { _id: 1 } });
      if (otherActive) throw new HttpError(409, "This candidate already has another active journey.");
    }
    const updates = parsed.data as Record<string, unknown>;
    if (parsed.data.milestones) updates.journeyCompletionPercentage = calculateJourneyCompletion(parsed.data.milestones);
    updates.updatedAt = new Date();
    updates.updatedBy = new ObjectId(user.id);
    await CandidateJourney.updateOne({ _id: new ObjectId(id), tenantId: new ObjectId(user.tenantId) }, { $set: updates }, { runValidators: true });
    if (parsed.data.status && parsed.data.status !== "ACTIVE" && journey.status === "ACTIVE") {
      const enrollments = await db.collection("batchEnrollments").find({ tenantId: new ObjectId(user.tenantId), candidateJourneyId: journey._id, status: "ACTIVE" }).toArray();
      await db.collection("batchEnrollments").updateMany({ tenantId: new ObjectId(user.tenantId), candidateJourneyId: journey._id, status: "ACTIVE" }, { $set: { status: "ENDED", endedAt: new Date(), endedBy: new ObjectId(user.id) } });
      for (const enrollment of enrollments) await db.collection("batches").updateOne({ _id: enrollment.batchId, tenantId: new ObjectId(user.tenantId), enrolledCount: { $gt: 0 } }, { $inc: { enrolledCount: -1 } });
    }
    await db.collection("candidateActivities").insertOne({ tenantId: new ObjectId(user.tenantId), candidateId: journey.candidateId, actorId: new ObjectId(user.id), action: "JOURNEY_UPDATED", description: "Journey stage or progress updated.", createdAt: new Date() });
    await audit({ tenantId: user.tenantId, actorId: user.id, action: "UPDATE_JOURNEY", entityType: "candidateJourney", entityId: id, summary: "Updated candidate journey progress." });
    return NextResponse.json({ success: true, journeyCompletionPercentage: updates.journeyCompletionPercentage ?? journey.journeyCompletionPercentage });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as { code: number }).code === 11000) return NextResponse.json({ error: "This candidate already has another active journey." }, { status: 409 });
    return jsonError(error);
  }
}
