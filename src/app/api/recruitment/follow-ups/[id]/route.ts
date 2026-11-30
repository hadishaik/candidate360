import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { assertTrainerOwnsCandidateJourney } from "@/lib/services/permissions";
import { isApplicationTransitionAllowed, normalizeApplicationStatus } from "@/lib/utils/recruitment";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("COMPLETE"), channel: z.enum(["CALL", "EMAIL", "WHATSAPP", "MEETING", "PORTAL", "OTHER"]), contactPerson: z.string().trim().max(160).optional().or(z.literal("")), outcome: z.enum(["NO_RESPONSE", "IN_PROGRESS", "RESUME_REQUESTED", "SHORTLISTED", "INTERVIEW_UPDATE", "ON_HOLD", "OFFER_UPDATE", "REJECTED", "OTHER"]), notes: z.string().trim().max(3000).optional().or(z.literal("")), progressUpdate: z.string().trim().max(2000).optional().or(z.literal("")), nextApplicationStatus: z.enum(["RESUME_SENT", "SCREENING", "SHORTLISTED", "ON_HOLD", "OFFER_RECEIVED", "REJECTED", "WITHDRAWN"]).optional(), rejectionReason: z.enum(["SKILLS_MISMATCH", "EXPERIENCE_MISMATCH", "COMMUNICATION", "SALARY_MISMATCH", "ROLE_FILLED", "OTHER"]).optional().or(z.literal("")), rejectionFeedback: z.string().trim().max(2000).optional().or(z.literal("")), holdReason: z.string().trim().max(1000).optional().or(z.literal("")), withdrawalReason: z.string().trim().max(1000).optional().or(z.literal("")), nextFollowUpAt: z.string().max(40).optional().or(z.literal("")), nextOwnerId: z.string().regex(/^[a-f\d]{24}$/i).optional().or(z.literal("")) }),
  z.object({ action: z.literal("CANCEL"), reason: z.string().trim().max(1000).optional().or(z.literal("")) }),
]);

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser(["ADMIN", "RECRUITER", "TRAINER"]);
    const { id } = await params;
    if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid follow-up ID.");
    const parsed = updateSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Invalid follow-up update.");
    const input = parsed.data;
    const db = await getDb();
    const tenantId = new ObjectId(user.tenantId);
    const followUp = await db.collection("recruitmentFollowUps").findOne({ _id: new ObjectId(id), tenantId });
    if (!followUp) throw new HttpError(404, "Follow-up not found.");
    if (user.role === "TRAINER") await assertTrainerOwnsCandidateJourney(user, followUp.candidateJourneyId as ObjectId);
    if (followUp.status !== "SCHEDULED") throw new HttpError(409, "Only scheduled follow-ups can be completed or cancelled.");
    const application = await db.collection("applications").findOne({ _id: followUp.applicationId, tenantId });
    if (!application) throw new HttpError(404, "Linked application not found.");
    const followUpBatchId = followUp.batchId instanceof ObjectId
      ? followUp.batchId
      : application.batchId instanceof ObjectId
        ? application.batchId
        : null;
    const batch = followUpBatchId
      ? await db.collection("batches").findOne({ _id: followUpBatchId, tenantId }, { projection: { name: 1, code: 1, responsibleTrainerId: 1 } })
      : null;
    const responsibleTrainerId = followUp.responsibleTrainerId instanceof ObjectId
      ? followUp.responsibleTrainerId
      : batch?.responsibleTrainerId instanceof ObjectId
        ? batch.responsibleTrainerId
        : null;
    const now = new Date();
    const priorApplicationStatus = normalizeApplicationStatus(application.status);
    const nextApplicationStatus = input.action === "COMPLETE" && input.nextApplicationStatus
      ? normalizeApplicationStatus(input.nextApplicationStatus)
      : priorApplicationStatus;
    if (input.action === "COMPLETE" && input.nextApplicationStatus &&
      !isApplicationTransitionAllowed(priorApplicationStatus, nextApplicationStatus)) {
      throw new HttpError(409, `Application status cannot move from ${priorApplicationStatus.replaceAll("_", " ")} to ${nextApplicationStatus.replaceAll("_", " ")}.`);
    }
    if (input.action === "COMPLETE" && nextApplicationStatus === "REJECTED" &&
      (!input.rejectionReason || !input.rejectionFeedback?.trim()))
      throw new HttpError(400, "Select a rejection reason and record the employer's rejection feedback.");
    if (input.action === "COMPLETE" && nextApplicationStatus === "WITHDRAWN" && !input.withdrawalReason?.trim())
      throw new HttpError(400, "A withdrawal reason is required.");
    if (input.action === "COMPLETE" && nextApplicationStatus === "ON_HOLD" &&
      (!input.holdReason?.trim() || !input.nextFollowUpAt))
      throw new HttpError(400, "An on-hold reason and a next follow-up date are required.");
    if (input.action === "COMPLETE" && ["REJECTED", "WITHDRAWN"].includes(nextApplicationStatus) && input.nextFollowUpAt)
      throw new HttpError(400, "A new follow-up cannot be scheduled for a rejected or withdrawn application.");
    if (input.action === "CANCEL") {
      const cancellation = await db.collection("recruitmentFollowUps").updateOne(
        { _id: followUp._id, tenantId, status: "SCHEDULED" },
        { $set: { status: "CANCELLED", cancelledAt: now, cancelledBy: new ObjectId(user.id), cancelReason: input.reason || "", updatedAt: now, updatedBy: new ObjectId(user.id) } },
      );
      if (cancellation.modifiedCount !== 1)
        throw new HttpError(409, "This follow-up has already been updated. Refresh and try again.");
      await db.collection("applicationActivities").insertOne({ tenantId, applicationId: application._id, actorId: new ObjectId(user.id), action: "FOLLOW_UP_CANCELLED", fromStatus: application.status, toStatus: application.status, details: input.reason || "Scheduled follow-up cancelled.", changes: { followUpId: followUp._id }, createdAt: now });
      return NextResponse.json({ success: true, status: "CANCELLED" }, { headers: { "Cache-Control": "no-store" } });
    }
    // Validate the complete next-action payload before changing the current record.
    // This prevents an invalid next date or owner from leaving a follow-up completed
    // when the user receives an error response.
    let nextScheduledAt: Date | null = null;
    let nextOwnerId: ObjectId | null = null;
    if (input.nextFollowUpAt) {
      nextScheduledAt = new Date(input.nextFollowUpAt);
      if (!Number.isFinite(nextScheduledAt.getTime()) || nextScheduledAt.getTime() < Date.now() - 60_000)
        throw new HttpError(400, "The next follow-up date must be in the future.");
      const existingNext = await db.collection("recruitmentFollowUps").findOne({
        tenantId, applicationId: application._id, status: "SCHEDULED", _id: { $ne: followUp._id },
      }, { projection: { _id: 1 } });
      if (existingNext) throw new HttpError(409, "This application already has another open follow-up. Complete or cancel it before scheduling the next one.");
      const currentOwner = followUp.ownerId instanceof ObjectId ? followUp.ownerId : responsibleTrainerId;
      nextOwnerId = input.nextOwnerId ? new ObjectId(input.nextOwnerId) : currentOwner;
      if (!nextOwnerId) throw new HttpError(400, "Select an active owner for the next follow-up.");
      const owner = await db.collection("users").findOne({ _id: nextOwnerId, tenantId, role: { $in: ["TENANT_ADMIN", "ADMIN", "RECRUITER", "TRAINER"] }, status: "ACTIVE" }, { projection: { _id: 1 } });
      if (!owner) throw new HttpError(400, "Select an active owner for the next follow-up.");
      if (user.role === "TRAINER" && String(nextOwnerId) !== user.id)
        throw new HttpError(403, "Trainers can assign follow-ups only to themselves.");
    }

    const completedAt = now;
    const update = {
      status: "COMPLETED", completedAt, completedBy: new ObjectId(user.id),
      channel: input.channel, contactPerson: input.contactPerson || "", outcome: input.outcome,
      notes: input.notes || "", progressUpdate: input.progressUpdate || "",
      applicationStatusSnapshot: nextApplicationStatus,
      updatedAt: now, updatedBy: new ObjectId(user.id),
    };
    const result = await db.collection("recruitmentFollowUps").updateOne({ _id: followUp._id, tenantId, status: "SCHEDULED" }, { $set: update });
    if (result.modifiedCount !== 1) throw new HttpError(409, "This follow-up has already been updated. Refresh and try again.");
    if (nextApplicationStatus !== priorApplicationStatus) {
      const applicationUpdate: Record<string, unknown> = {
        status: nextApplicationStatus,
        updatedAt: now,
        updatedBy: new ObjectId(user.id),
      };
      if (nextApplicationStatus === "OFFER_RECEIVED" && priorApplicationStatus !== "OFFER_RECEIVED")
        applicationUpdate.offerReceivedAt = now;
      if (nextApplicationStatus === "REJECTED") {
        applicationUpdate.rejectionReason = input.rejectionReason;
        applicationUpdate.rejectionFeedback = input.rejectionFeedback?.trim() || "";
      }
      if (nextApplicationStatus === "WITHDRAWN")
        applicationUpdate.withdrawalReason = input.withdrawalReason?.trim() || "";
      if (nextApplicationStatus === "ON_HOLD")
        applicationUpdate.holdReason = input.holdReason?.trim() || "";
      const statusResult = await db.collection("applications").updateOne(
        { _id: application._id, tenantId, status: application.status },
        { $set: applicationUpdate },
      );
      if (statusResult.matchedCount !== 1) {
        await db.collection("recruitmentFollowUps").updateOne(
          { _id: followUp._id, tenantId, status: "COMPLETED", completedBy: new ObjectId(user.id), completedAt },
          { $set: { status: "SCHEDULED", applicationStatusSnapshot: priorApplicationStatus, notes: String(followUp.notes || ""), updatedAt: now, updatedBy: new ObjectId(user.id) }, $unset: { completedAt: "", completedBy: "", channel: "", contactPerson: "", outcome: "", progressUpdate: "" } },
        );
        throw new HttpError(409, "The application changed while this update was being saved. Refresh and try again.");
      }
      await db.collection("applicationActivities").insertOne({
        tenantId, applicationId: application._id, actorId: new ObjectId(user.id),
        action: "APPLICATION_STATUS_CHANGED", fromStatus: priorApplicationStatus, toStatus: nextApplicationStatus,
        details: `Application progress updated through a follow-up: ${input.progressUpdate || input.outcome.replaceAll("_", " ")}.`,
        changes: { followUpId: followUp._id }, createdAt: now,
      });
    }
    let nextFollowUpId: string | null = null;
    if (nextScheduledAt && nextOwnerId) {
      const next = await db.collection("recruitmentFollowUps").insertOne({
        tenantId, applicationId: application._id, candidateJourneyId: followUp.candidateJourneyId,
        candidateId: followUp.candidateId, jobOpeningId: followUp.jobOpeningId,
        companyName: followUp.companyName, roleTitle: followUp.roleTitle,
        applicationStatusSnapshot: nextApplicationStatus,
        ...(followUpBatchId ? {
          batchId: followUpBatchId,
          batchName: String(followUp.batchName || batch?.name || "Batch"),
          batchCode: String(followUp.batchCode || batch?.code || ""),
          ...(responsibleTrainerId ? { responsibleTrainerId } : {}),
        } : {}),
        scheduledAt: nextScheduledAt, status: "SCHEDULED", notes: "Created after a completed follow-up.",
        ownerId: nextOwnerId, createdBy: new ObjectId(user.id), createdAt: now, updatedAt: now,
      });
      nextFollowUpId = String(next.insertedId);
    }
    const detail = [input.outcome.replaceAll("_", " "), input.progressUpdate, input.notes].filter(Boolean).join(" · ") || "Follow-up completed.";
    await db.collection("applicationActivities").insertOne({
      tenantId, applicationId: application._id, actorId: new ObjectId(user.id),
      action: "FOLLOW_UP_COMPLETED", fromStatus: priorApplicationStatus, toStatus: nextApplicationStatus,
      details: detail, changes: { followUpId: followUp._id, channel: input.channel, contactPerson: input.contactPerson || "", outcome: input.outcome, nextFollowUpId }, createdAt: now,
    });
    return NextResponse.json({ success: true, status: "COMPLETED", applicationStatus: nextApplicationStatus, nextFollowUpId }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
