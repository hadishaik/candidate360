import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser, tenantScope } from "@/lib/authz";
import { HttpError, jsonError, assertSameOrigin, readJson } from "@/lib/security/http";
import { archiveResource, updateResource } from "@/lib/services/resources";
import { candidateDto } from "@/lib/services/candidates";
import { getTrainerCandidateIds, getTrainerCandidateJourneyIds, getTrainerBatchIds, assertTrainerOwnsBatch, assertTrainerOwnsCandidateJourney } from "@/lib/services/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ resource: string; id: string }> }) {
  try {
    await ensureIndexes();
    const user = await requireUser();
    const { resource, id } = await params;
    if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid record ID.");
    const db = await getDb();
    if (user.role === "SUPER_ADMIN" || user.role === "CANDIDATE") throw new HttpError(403, "This account cannot access tenant workspace records.");
    if (resource === "candidates") {
      const allowed = user.role === "ADMIN" || user.role === "RECRUITER" || (await getTrainerCandidateIds(user)).some((value) => value.toString() === id);
      if (!allowed) throw new HttpError(404, "Candidate not found.");
      const doc = await db.collection("candidates").findOne({ _id: new ObjectId(id), ...tenantScope(user), status: { $ne: "ARCHIVED" } });
      if (!doc) throw new HttpError(404, "Candidate not found.");
      const trainerJourneyIds = user.role === "TRAINER" ? await getTrainerCandidateJourneyIds(user) : null;
      const journeys = await db.collection("candidateJourneys").find({
        tenantId: new ObjectId(user.tenantId),
        candidateId: doc._id,
        status: { $ne: "ARCHIVED" },
        ...(trainerJourneyIds ? { _id: { $in: trainerJourneyIds } } : {}),
      }).sort({ updatedAt: -1 }).toArray();
      journeys.sort((a, b) => Number(b.status === "ACTIVE") - Number(a.status === "ACTIVE") || new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
      const journey = journeys[0];
      const programme = journey?.programmeId ? await db.collection("programmes").findOne({ _id: journey.programmeId, tenantId: new ObjectId(user.tenantId) }, { projection: { name: 1, code: 1 } }) : null;
      const activities = user.role === "ADMIN" ? await db.collection("candidateActivities").find({ tenantId: new ObjectId(user.tenantId), candidateId: doc._id }).sort({ createdAt: -1 }).limit(30).toArray() : [];
      return NextResponse.json({ candidate: { ...candidateDto(doc, user.role), programmeId: journey?.programmeId ? String(journey.programmeId) : null, programmeName: programme ? `${programme.name} (${programme.code})` : null, journeyId: journey?._id.toString(), journeyStatus: journey?.status || null, currentStage: journey?.currentStage, journeyCompletionPercentage: journey?.journeyCompletionPercentage, milestones: journey?.milestones, performanceScore: journey?.performanceScore, jobReadinessScore: journey?.jobReadinessScore, journeys: journeys.map((item) => ({ id: String(item._id), status: item.status, currentStage: item.currentStage, completion: item.journeyCompletionPercentage || 0, createdAt: item.createdAt, updatedAt: item.updatedAt })) }, activities: activities.map((activity) => ({ action: activity.action, description: activity.description, createdAt: activity.createdAt })) }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const collectionMap: Record<string, string> = {
      programmes: "programmes", batches: "batches", trainingSessions: "trainingSessions", assessments: "assessments",
      companies: "companies", companyContacts: "companyContacts", jobOpenings: "jobOpenings", applications: "applications", interviews: "interviews", placements: "placements",
    };
    const collectionName = collectionMap[resource];
    const canRead = user.role === "ADMIN" || (user.role === "RECRUITER" && ["companies", "companyContacts", "jobOpenings", "applications", "interviews"].includes(resource)) || (user.role === "INTERVIEWER" && resource === "interviews") || (user.role === "TRAINER" && ["batches", "trainingSessions", "assessments", "applications", "companies", "jobOpenings"].includes(resource));
    if (!canRead) throw new HttpError(403, "You do not have permission to view this record.");
    if (!collectionName) throw new HttpError(404, "Resource not found.");
    if (user.role === "TRAINER") {
      if (resource === "batches") {
        if (!(await getTrainerBatchIds(user)).some((value) => value.toString() === id)) throw new HttpError(404, "Batch not found.");
      } else if (["trainingSessions", "assessments"].includes(resource)) {
        // Fetch the parent batch id first, then authorize against the current active trainer assignment.
      } else if (["companies", "jobOpenings"].includes(resource)) {
        // Read-only, tenant-scoped lookup data used to select an open role.
      } else if (resource === "applications") {
        // The application is checked again against the trainer's current batch/grant scope below.
      } else throw new HttpError(403, "Admin access required.");
    }
    const doc = await db.collection(collectionName).findOne({ _id: new ObjectId(id), ...tenantScope(user) });
    if (!doc) throw new HttpError(404, "Record not found.");
    if (user.role === "INTERVIEWER" && resource === "interviews" && String(doc.interviewerId || "") !== user.id)
      throw new HttpError(404, "Interview not found.");
    if (user.role === "TRAINER" && ["trainingSessions", "assessments"].includes(resource)) await assertTrainerOwnsBatch(user, String(doc.batchId));
    if (user.role === "TRAINER" && resource === "applications") await assertTrainerOwnsCandidateJourney(user, doc.candidateJourneyId as ObjectId);
    const trainerSafeFields: Record<string, string[]> = {
      companies: ["_id", "name", "relationshipType", "website", "location", "status", "createdAt", "updatedAt"],
      jobOpenings: ["_id", "companyId", "companyName", "title", "location", "employmentType", "requiredExperienceMin", "requiredExperienceMax", "vacancies", "status", "description", "createdAt", "updatedAt"],
    };
    const safeDoc = user.role === "TRAINER" && trainerSafeFields[resource]
      ? Object.fromEntries(Object.entries(doc).filter(([key]) => trainerSafeFields[resource].includes(key)))
      : doc;
    return NextResponse.json(safeDoc, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ resource: string; id: string }> }) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser();
    const { resource, id } = await params;
    return NextResponse.json(await updateResource(resource, id, await readJson(request), user), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ resource: string; id: string }> }) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser(["ADMIN"]);
    const { resource, id } = await params;
    return NextResponse.json(await archiveResource(resource, id, user));
  } catch (error) { return jsonError(error); }
}
