import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { HttpError, jsonError } from "@/lib/security/http";
import { assertTrainerOwnsCandidateJourney } from "@/lib/services/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await ensureIndexes();
    const user = await requireUser(["ADMIN", "RECRUITER", "TRAINER"]);
    const { id } = await params;
    if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid application ID.");
    const db = await getDb();
    const tenantId = new ObjectId(user.tenantId);
    const application = await db.collection("applications").findOne({ _id: new ObjectId(id), tenantId });
    if (!application) throw new HttpError(404, "Application not found.");
    if (user.role === "TRAINER") await assertTrainerOwnsCandidateJourney(user, application.candidateJourneyId as ObjectId);
    const [activities, journey, interviews, placement, followUps] = await Promise.all([
      db.collection("applicationActivities").find({ tenantId, applicationId: application._id })
        .sort({ createdAt: -1, _id: -1 }).limit(100).toArray(),
      db.collection("candidateJourneys").findOne({ _id: application.candidateJourneyId, tenantId }, { projection: { candidateId: 1 } }),
      db.collection("interviews").find({ tenantId, applicationId: application._id })
        .sort({ scheduledAt: 1, createdAt: 1 }).toArray(),
      db.collection("placements").findOne({ tenantId, applicationId: application._id }),
      db.collection("recruitmentFollowUps").find({ tenantId, applicationId: application._id })
        .sort({ scheduledAt: -1, createdAt: -1 }).limit(100).toArray(),
    ]);
    const candidate = journey?.candidateId ? await db.collection("candidates").findOne(
      { _id: journey.candidateId, tenantId }, { projection: { fullName: 1 } },
    ) : null;
    const actorIds = activities.map((activity) => activity.actorId as ObjectId).filter((value) => value instanceof ObjectId);
    const followUpUserIds = [...new Set(followUps.flatMap((item) => [item.ownerId, item.completedBy, item.createdBy].filter((value) => value instanceof ObjectId).map((value) => String(value))))].map((value) => new ObjectId(value));
    const followUpUsers = followUpUserIds.length ? await db.collection("users").find(
      { tenantId, _id: { $in: followUpUserIds } }, { projection: { name: 1 } },
    ).toArray() : [];
    const followUpUserById = new Map(followUpUsers.map((item) => [String(item._id), item.name]));
    const actors = actorIds.length ? await db.collection("users").find(
      { tenantId, _id: { $in: actorIds } }, { projection: { name: 1, role: 1 } },
    ).toArray() : [];
    const actorById = new Map(actors.map((actor) => [String(actor._id), actor]));
    const interviewerIds = interviews.map((interview) => interview.interviewerId as ObjectId)
      .filter((value) => value instanceof ObjectId);
    const interviewers = interviewerIds.length ? await db.collection("users").find(
      { tenantId, _id: { $in: interviewerIds } }, { projection: { name: 1 } },
    ).toArray() : [];
    const interviewerById = new Map(interviewers.map((interviewer) => [String(interviewer._id), interviewer]));
    return NextResponse.json({
      application: {
        id: String(application._id), candidateName: candidate?.fullName || "Candidate",
        companyName: application.companyName || "Company", roleTitle: application.roleTitle || "Role",
        appliedDate: application.appliedDate, status: application.status,
        offeredCtc: application.offeredCtc ?? null, joiningDate: application.joiningDate || null,
        offerNotes: application.offerNotes || "",
        rejectionReason: application.rejectionReason || "", rejectionFeedback: application.rejectionFeedback || "",
        withdrawalReason: application.withdrawalReason || "", holdReason: application.holdReason || "",
        notes: application.notes || "",
      },
      activities: activities.map((activity) => ({
        id: String(activity._id), action: activity.action, fromStatus: activity.fromStatus || null,
        toStatus: activity.toStatus || null, details: activity.details || "",
        changes: activity.changes || {}, createdAt: activity.createdAt,
        actorName: actorById.get(String(activity.actorId))?.name || "System",
      })),
      followUps: followUps.map((followUp) => ({
        id: String(followUp._id), scheduledAt: followUp.scheduledAt || null,
        completedAt: followUp.completedAt || null, status: followUp.status || "SCHEDULED",
        channel: followUp.channel || "", contactPerson: followUp.contactPerson || "",
        outcome: followUp.outcome || "", notes: followUp.notes || "",
        progressUpdate: followUp.progressUpdate || "",
        ownerName: followUp.ownerId ? followUpUserById.get(String(followUp.ownerId)) || "Inactive user" : "Unassigned",
        completedByName: followUp.completedBy ? followUpUserById.get(String(followUp.completedBy)) || "Former user" : "",
        createdByName: followUp.createdBy ? followUpUserById.get(String(followUp.createdBy)) || "Former user" : "",
        cancelReason: followUp.cancelReason || "",
      })),
      interviews: interviews.map((interview) => ({
        id: String(interview._id), roundName: interview.roundName || "Interview round",
        scheduledAt: interview.scheduledAt || null, status: interview.status || "SCHEDULED",
        interviewerName: interviewerById.get(String(interview.interviewerId))?.name || "Not assigned",
        feedback: interview.feedback || "", outcomeNotes: interview.outcomeNotes || "",
        scorecard: Array.isArray(interview.scorecard) ? interview.scorecard : [],
        holdReason: interview.holdReason || "", nextFollowUpAt: interview.nextFollowUpAt || null,
      })),
      placement: placement ? {
        id: String(placement._id), companyName: placement.companyName || "Company",
        designation: placement.designation || "Role", ctc: placement.ctc ?? null,
        joiningDate: placement.joiningDate || null, joinedAt: placement.joinedAt || null,
        status: placement.status || "OFFER_ACCEPTED", dropReason: placement.dropReason || "",
      } : null,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}
