import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { assertTrainerOwnsCandidateJourney, getTrainerCandidateJourneyIds } from "@/lib/services/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const finalApplicationStatuses = new Set([
  "REJECTED", "WITHDRAWN", "CLOSED", "OFFER_ACCEPTED",
  "PLACED", "PLACEMENT_DROPPED",
]);

const createSchema = z.object({
  // applicationId remains accepted for compatibility with older clients.
  applicationId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  applicationIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).min(1).max(1000).optional(),
  batchId: z.string().regex(/^[a-f\d]{24}$/i).optional().or(z.literal("")),
  scheduledAt: z.string().min(10).max(40),
  ownerId: z.string().regex(/^[a-f\d]{24}$/i).optional().or(z.literal("")),
  notes: z.string().trim().max(3000).optional().or(z.literal("")),
}).superRefine((value, context) => {
  const ids = value.applicationIds?.length ? value.applicationIds : value.applicationId ? [value.applicationId] : [];
  if (!ids.length) context.addIssue({ code: "custom", path: ["applicationIds"], message: "Select at least one application." });
  if (new Set(ids).size !== ids.length) context.addIssue({ code: "custom", path: ["applicationIds"], message: "An application was selected more than once." });
});

function parseDate(value: string, label: string) {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw new HttpError(400, `${label} is invalid.`);
  return parsed;
}

async function resolveRows(rows: Record<string, unknown>[], tenantId: ObjectId) {
  const db = await getDb();
  const applicationIds = [...new Set(rows.map((row) => String(row.applicationId)))].filter(ObjectId.isValid).map((id) => new ObjectId(id));
  const ownerIds = [...new Set(rows.flatMap((row) => [row.ownerId, row.responsibleTrainerId].map((value) => String(value || ""))))].filter(ObjectId.isValid).map((id) => new ObjectId(id));
  const creatorIds = [...new Set(rows.map((row) => String(row.createdBy || "")))].filter(ObjectId.isValid).map((id) => new ObjectId(id));
  const journeyIds = [...new Set(rows.map((row) => String(row.candidateJourneyId || "")))].filter(ObjectId.isValid).map((id) => new ObjectId(id));
  const [applications, journeys, owners, creators] = await Promise.all([
    applicationIds.length ? db.collection("applications").find({ tenantId, _id: { $in: applicationIds } }, { projection: { candidateJourneyId: 1, candidateId: 1, companyName: 1, roleTitle: 1, status: 1, batchId: 1 } }).toArray() : Promise.resolve([]),
    journeyIds.length ? db.collection("candidateJourneys").find({ tenantId, _id: { $in: journeyIds } }, { projection: { candidateId: 1, batchId: 1 } }).toArray() : Promise.resolve([]),
    ownerIds.length ? db.collection("users").find({ tenantId, _id: { $in: ownerIds } }, { projection: { name: 1 } }).toArray() : Promise.resolve([]),
    creatorIds.length ? db.collection("users").find({ tenantId, _id: { $in: creatorIds } }, { projection: { name: 1 } }).toArray() : Promise.resolve([]),
  ]);
  const journeyById = new Map(journeys.map((journey) => [String(journey._id), journey]));
  const applicationById = new Map(applications.map((application) => [String(application._id), application]));
  const batchIds = [...new Set(rows.map((row) => {
    const application = applicationById.get(String(row.applicationId));
    const journey = journeyById.get(String(row.candidateJourneyId || application?.candidateJourneyId || ""));
    return String(row.batchId || journey?.batchId || application?.batchId || "");
  }))].filter(ObjectId.isValid).map((id) => new ObjectId(id));
  const batches = batchIds.length ? await db.collection("batches").find({ tenantId, _id: { $in: batchIds } }, { projection: { name: 1, code: 1, responsibleTrainerId: 1 } }).toArray() : [];
  const batchById = new Map(batches.map((item) => [String(item._id), item]));
  const missingTrainerIds = [...new Set(batches.map((batch) => String(batch.responsibleTrainerId || "")))].filter((id) => ObjectId.isValid(id) && !ownerIds.some((ownerId) => ownerId.toString() === id)).map((id) => new ObjectId(id));
  const additionalTrainers = missingTrainerIds.length ? await db.collection("users").find({ tenantId, _id: { $in: missingTrainerIds } }, { projection: { name: 1 } }).toArray() : [];
  const candidateIds = [...new Set(rows.map((row) => {
    const app = applicationById.get(String(row.applicationId));
    const journey = journeyById.get(String(row.candidateJourneyId || app?.candidateJourneyId || ""));
    return String(app?.candidateId || row.candidateId || journey?.candidateId || "");
  }))].filter(ObjectId.isValid).map((id) => new ObjectId(id));
  const candidates = candidateIds.length ? await db.collection("candidates").find({ tenantId, _id: { $in: candidateIds } }, { projection: { fullName: 1, primaryEmail: 1 } }).toArray() : [];
  const appById = applicationById;
  const ownerById = new Map([...owners, ...additionalTrainers].map((item) => [String(item._id), item]));
  const creatorById = new Map(creators.map((item) => [String(item._id), item]));
  const candidateById = new Map(candidates.map((item) => [String(item._id), item]));
  return rows.map((row) => {
    const app = appById.get(String(row.applicationId));
    const candidateId = String(app?.candidateId || row.candidateId || journeyById.get(String(row.candidateJourneyId))?.candidateId || "");
    const candidate = candidateById.get(candidateId);
    return {
      id: String(row._id),
      applicationId: String(row.applicationId),
      batchId: String(row.batchId || app?.batchId || journeyById.get(String(row.candidateJourneyId || app?.candidateJourneyId || ""))?.batchId || ""),
      batchName: String(row.batchName || batchById.get(String(row.batchId || app?.batchId || journeyById.get(String(row.candidateJourneyId || app?.candidateJourneyId || ""))?.batchId || ""))?.name || "Unassigned batch"),
      batchCode: String(row.batchCode || batchById.get(String(row.batchId || app?.batchId || journeyById.get(String(row.candidateJourneyId || app?.candidateJourneyId || ""))?.batchId || ""))?.code || ""),
      responsibleTrainerId: String(row.responsibleTrainerId || batchById.get(String(row.batchId || app?.batchId || journeyById.get(String(row.candidateJourneyId || app?.candidateJourneyId || ""))?.batchId || ""))?.responsibleTrainerId || ""),
      responsibleTrainerName: row.responsibleTrainerId ? ownerById.get(String(row.responsibleTrainerId))?.name || "Former trainer" : batchById.get(String(row.batchId || app?.batchId || journeyById.get(String(row.candidateJourneyId || app?.candidateJourneyId || ""))?.batchId || ""))?.responsibleTrainerId ? ownerById.get(String(batchById.get(String(row.batchId || app?.batchId || journeyById.get(String(row.candidateJourneyId || app?.candidateJourneyId || ""))?.batchId || ""))?.responsibleTrainerId))?.name || "Assigned trainer" : "Unassigned",
      candidateJourneyId: String(row.candidateJourneyId),
      candidateId,
      candidateName: candidate?.fullName || "Candidate",
      candidateEmail: candidate?.primaryEmail || "",
      companyName: String(row.companyName || app?.companyName || "Company"),
      roleTitle: String(row.roleTitle || app?.roleTitle || "Role"),
      applicationStatus: String(app?.status || row.applicationStatusSnapshot || "APPLIED"),
      applicationStatusSnapshot: String(row.applicationStatusSnapshot || "APPLIED"),
      scheduledAt: row.scheduledAt,
      completedAt: row.completedAt || null,
      status: row.status,
      channel: row.channel || "",
      contactPerson: row.contactPerson || "",
      outcome: row.outcome || "",
      notes: row.notes || "",
      progressUpdate: row.progressUpdate || "",
      ownerId: row.ownerId ? String(row.ownerId) : "",
      ownerName: row.ownerId ? ownerById.get(String(row.ownerId))?.name || "Inactive user" : "Unassigned",
      createdByName: row.createdBy ? creatorById.get(String(row.createdBy))?.name || "Former user" : "—",
      createdAt: row.createdAt,
    };
  });
}

export async function GET(request: Request) {
  try {
    await ensureIndexes();
    const user = await requireUser(["ADMIN", "RECRUITER", "TRAINER"]);
    const url = new URL(request.url);
    const bucket = url.searchParams.get("bucket") || "overdue";
    if (!["overdue", "upcoming", "completed", "cancelled", "all"].includes(bucket)) throw new HttpError(400, "Invalid follow-up filter.");
    const page = Math.max(1, Math.min(5000, Number(url.searchParams.get("page") || 1) || 1));
    const search = (url.searchParams.get("search") || "").trim().toLocaleLowerCase();
    const requestedPageSize = Math.max(1, Math.min(10000, Number(url.searchParams.get("pageSize") || 20) || 20));
    const pageSize = search ? Math.max(requestedPageSize, 10000) : requestedPageSize;
    const now = new Date();
    const tenantId = new ObjectId(user.tenantId);
    const filter: Record<string, unknown> = { tenantId };
    if (bucket === "overdue") Object.assign(filter, { status: "SCHEDULED", scheduledAt: { $lt: now } });
    if (bucket === "upcoming") Object.assign(filter, { status: "SCHEDULED", scheduledAt: { $gte: now } });
    if (bucket === "completed") filter.status = "COMPLETED";
    if (bucket === "cancelled") filter.status = "CANCELLED";
    if (url.searchParams.get("applicationId")) {
      const value = url.searchParams.get("applicationId")!;
      if (!ObjectId.isValid(value)) throw new HttpError(400, "Invalid application ID.");
      filter.applicationId = new ObjectId(value);
    }
    if (url.searchParams.get("batchId")) {
      const value = url.searchParams.get("batchId")!;
      if (!ObjectId.isValid(value)) throw new HttpError(400, "Invalid batch ID.");
      filter.batchId = new ObjectId(value);
    }
    if (url.searchParams.get("ownerId")) {
      const value = url.searchParams.get("ownerId")!;
      if (!ObjectId.isValid(value)) throw new HttpError(400, "Invalid owner ID.");
      filter.ownerId = new ObjectId(value);
    }
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    if (from || to) {
      const range: Record<string, Date> = {};
      const startDate = from ? parseDate(from, "Start date") : undefined;
      const endDate = to ? parseDate(to, "End date") : undefined;
      if (startDate && endDate && startDate.getTime() > endDate.getTime())
        throw new HttpError(400, "Start date cannot be after end date.");
      if (startDate) range.$gte = startDate;
      if (endDate) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(to || "")) endDate.setUTCHours(23, 59, 59, 999);
        range.$lte = endDate;
      }
      filter.scheduledAt = { ...(filter.scheduledAt as object || {}), ...range };
    }
    if (user.role === "TRAINER") {
      const journeyIds = await getTrainerCandidateJourneyIds(user);
      if (!journeyIds.length) return NextResponse.json({ items: [], total: 0, page, pageSize, pages: 0 }, { headers: { "Cache-Control": "private, no-store" } });
      filter.candidateJourneyId = { $in: journeyIds };
    }
    const db = await getDb();
    const collection = db.collection("recruitmentFollowUps");
    const [total, rows] = await Promise.all([
      collection.countDocuments(filter),
      collection.find(filter).sort({ scheduledAt: bucket === "completed" ? -1 : 1, createdAt: -1, _id: -1 })
        .skip(search ? 0 : (page - 1) * pageSize).limit(pageSize).toArray(),
    ]);
    const items = await resolveRows(rows, tenantId);
    const filteredItems = search ? items.filter((item) => [item.candidateName, item.companyName, item.roleTitle, item.ownerName, item.batchName, item.batchCode, item.responsibleTrainerName, item.contactPerson, item.notes, item.progressUpdate].join(" ").toLocaleLowerCase().includes(search)) : items;
    return NextResponse.json({ items: filteredItems, total: search ? filteredItems.length : total, page, pageSize, pages: Math.ceil((search ? filteredItems.length : total) / pageSize) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser(["ADMIN", "RECRUITER", "TRAINER"]);
    const parsed = createSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Invalid follow-up details.");
    const input = parsed.data;
    const applicationIds = [...new Set(input.applicationIds?.length ? input.applicationIds : input.applicationId ? [input.applicationId] : [])];
    const db = await getDb();
    const tenantId = new ObjectId(user.tenantId);
    const objectIds = applicationIds.map((id) => new ObjectId(id));
    const applications = await db.collection("applications").find({ _id: { $in: objectIds }, tenantId }).toArray();
    if (applications.length !== objectIds.length) throw new HttpError(404, "One or more selected applications were not found in this tenant.");
    const journeyIds = [...new Set(applications.map((application) => String(application.candidateJourneyId || "")))].filter(ObjectId.isValid).map((id) => new ObjectId(id));
    const journeys = journeyIds.length ? await db.collection("candidateJourneys").find({ tenantId, _id: { $in: journeyIds } }, { projection: { candidateId: 1, batchId: 1 } }).toArray() : [];
    if (journeys.length !== journeyIds.length) throw new HttpError(409, "One or more candidate journeys could not be resolved in this tenant.");
    const journeyById = new Map(journeys.map((journey) => [String(journey._id), journey]));
    const batchIds = [...new Set(applications.map((application) => {
      const journey = journeyById.get(String(application.candidateJourneyId || ""));
      const batchId = journey?.batchId || application.batchId;
      return batchId ? String(batchId) : "UNASSIGNED";
    }))];
    if (batchIds.length > 1) throw new HttpError(400, "Schedule one batch at a time. Select applications from a single batch.");
    const resolvedBatchId = batchIds[0] && batchIds[0] !== "UNASSIGNED" ? batchIds[0] : "";
    if (input.batchId && resolvedBatchId !== input.batchId) throw new HttpError(400, "The selected applications do not belong to the selected batch.");
    const batch = resolvedBatchId && ObjectId.isValid(resolvedBatchId)
      ? await db.collection("batches").findOne({ _id: new ObjectId(resolvedBatchId), tenantId }, { projection: { name: 1, code: 1, responsibleTrainerId: 1 } })
      : null;
    if (resolvedBatchId && !batch) throw new HttpError(409, "The linked batch could not be found. Refresh and try again.");
    const existingOpenFollowUps = await db.collection("recruitmentFollowUps").find(
      { tenantId, applicationId: { $in: objectIds }, status: "SCHEDULED" },
      { projection: { applicationId: 1 } },
    ).toArray();
    const alreadyScheduledIds = new Set(existingOpenFollowUps.map((item) => String(item.applicationId)));
    const applicationsToSchedule = applications.filter((application) => !alreadyScheduledIds.has(String(application._id)));
    if (!applicationsToSchedule.length) {
      throw new HttpError(409, "Every selected application already has an open follow-up. Complete or cancel the existing follow-up before scheduling another.");
    }
    const scheduledAt = parseDate(input.scheduledAt, "Follow-up date and time");
    if (scheduledAt.getTime() < Date.now() - 60_000) throw new HttpError(400, "A scheduled follow-up must be in the future. Use the application activity history to record past communication.");

    const trainerIdValue = batch?.responsibleTrainerId ? String(batch.responsibleTrainerId) : "";
    let ownerId: ObjectId;
    if (input.ownerId) ownerId = new ObjectId(input.ownerId);
    else if (user.role !== "TRAINER" && ObjectId.isValid(trainerIdValue)) ownerId = new ObjectId(trainerIdValue);
    else ownerId = new ObjectId(user.id);
    const owner = await db.collection("users").findOne({ _id: ownerId, tenantId, role: { $in: ["TENANT_ADMIN", "ADMIN", "RECRUITER", "TRAINER"] }, status: "ACTIVE" }, { projection: { _id: 1 } });
    if (!owner) throw new HttpError(400, "Select an active team member as the follow-up owner.");
    if (user.role === "TRAINER" && String(ownerId) !== user.id) throw new HttpError(403, "Trainers can assign follow-ups only to themselves.");

    const now = new Date();
    const rows = [];
    for (const application of applicationsToSchedule) {
      if (finalApplicationStatuses.has(String(application.status || "")))
        throw new HttpError(409, `A follow-up cannot be scheduled for ${String(application.companyName || "an application")} because it has reached a final outcome.`);
      const journeyId = application.candidateJourneyId as ObjectId;
      if (user.role === "TRAINER") await assertTrainerOwnsCandidateJourney(user, journeyId);
      const journey = journeyById.get(String(journeyId));
      const candidateId = application.candidateId instanceof ObjectId ? application.candidateId : journey?.candidateId;
      if (!(candidateId instanceof ObjectId)) throw new HttpError(400, "A candidate linked to one of the selected applications could not be resolved.");
      rows.push({
        tenantId, applicationId: application._id, candidateJourneyId: journeyId, candidateId,
        jobOpeningId: application.jobOpeningId, companyName: String(application.companyName || "Company"),
        roleTitle: String(application.roleTitle || "Role"), applicationStatusSnapshot: String(application.status || "APPLIED"),
        ...(resolvedBatchId && batch ? { batchId: new ObjectId(resolvedBatchId), batchName: String(batch.name || "Batch"), batchCode: String(batch.code || ""), ...(ObjectId.isValid(trainerIdValue) ? { responsibleTrainerId: new ObjectId(trainerIdValue) } : {}) } : {}),
        scheduledAt, status: "SCHEDULED", notes: input.notes || "", ownerId, createdBy: new ObjectId(user.id), createdAt: now, updatedAt: now,
      });
    }
    const result = await db.collection("recruitmentFollowUps").insertMany(rows, { ordered: true });
    await db.collection("applicationActivities").insertMany(applicationsToSchedule.map((application) => ({
      tenantId, applicationId: application._id, actorId: new ObjectId(user.id), action: "FOLLOW_UP_SCHEDULED",
      fromStatus: application.status, toStatus: application.status,
      details: `Batch follow-up scheduled for ${scheduledAt.toISOString()}.`,
      changes: { scheduledAt, ownerId, batchId: resolvedBatchId || null }, createdAt: now,
    })));
    return NextResponse.json({ success: true, createdCount: result.insertedCount, skippedExistingCount: alreadyScheduledIds.size, ids: Object.values(result.insertedIds).map(String), batchName: batch?.name || "Unassigned batch", ownerId: String(ownerId) }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
