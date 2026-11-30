import { ObjectId } from "mongodb";
import { Candidate, Interview } from "@/lib/db/models";
import { getDb } from "@/lib/db/mongodb";
import { tenantScope, type CurrentUser } from "@/lib/authz";
import { HttpError } from "@/lib/security/http";
import {
  getTrainerBatchIds,
  getTrainerCandidateIds,
  assertTrainerOwnsBatch,
  assertTrainerOwnsCandidateJourney,
  getTrainerCandidateJourneyIds,
} from "@/lib/services/permissions";
import { candidateDto, createCandidate } from "@/lib/services/candidates";
import { audit } from "@/lib/services/audit";
import {
  resourceSchemas,
  resourceNames,
  type ResourceName,
} from "@/lib/validations/schemas";
import { calculateExperienceYears } from "@/lib/utils/experience";
import { getPfHistoryWarnings } from "@/lib/utils/pf-history";
import { calculateJourneyCompletion } from "@/lib/utils/journey";
import {
  isApplicationTransitionAllowed,
  isPlacementTransitionAllowed,
  interviewOutcomeApplicationStatus,
  normalizeApplicationStatus,
} from "@/lib/utils/recruitment";
import { encryptSensitive } from "@/lib/security/crypto";
import { z } from "zod";

const collections: Record<ResourceName, string> = {
  candidates: "candidates",
  programmes: "programmes",
  batches: "batches",
  trainingSessions: "trainingSessions",
  assessments: "assessments",
  companies: "companies",
  companyContacts: "companyContacts",
  jobOpenings: "jobOpenings",
  applications: "applications",
  interviews: "interviews",
  placements: "placements",
};

const adminOnly: ResourceName[] = ["programmes", "placements"];
const recruiterResources: ResourceName[] = [
  "companies",
  "companyContacts",
  "jobOpenings",
  "applications",
  "interviews",
];
const trainerCreatable: ResourceName[] = ["trainingSessions", "assessments"];

function isAdmin(user: CurrentUser) {
  return ["SUPER_ADMIN", "TENANT_ADMIN", "ADMIN"].includes(user.role);
}

function assertResource(value: string): ResourceName {
  if (!resourceNames.includes(value as ResourceName))
    throw new HttpError(404, "Resource not found.");
  return value as ResourceName;
}

function serialize(value: unknown): unknown {
  if (value instanceof ObjectId) return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(serialize);
  if (value && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (
        [
          "passwordHash",
          "uanEncrypted",
          "memberIdEncrypted",
          "tokenHash",
        ].includes(key)
      )
        continue;
      result[key] = serialize(entry);
    }
    return result;
  }
  return value;
}

function requireObjectId(value: unknown, label: string): ObjectId {
  if (value instanceof ObjectId) return value;
  if (typeof value === "string" && ObjectId.isValid(value))
    return new ObjectId(value);
  throw new HttpError(400, `${label} is invalid.`);
}

function parseFollowUpDate(
  value: unknown,
  allowExistingPastDate = false,
): Date | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" && !(value instanceof Date))
    throw new HttpError(400, "Follow-up date is invalid.");
  const parsed = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(parsed.getTime()))
    throw new HttpError(400, "Follow-up date is invalid.");
  if (!allowExistingPastDate && parsed.getTime() < Date.now() - 60_000)
    throw new HttpError(400, "A new follow-up date cannot be in the past.");
  return parsed;
}

function validateApplicationOutcome(
  status: string,
  values: Record<string, unknown>,
): void {
  if (status === "REJECTED") {
    if (!String(values.rejectionReason || "").trim())
      throw new HttpError(400, "Select a structured rejection reason.");
    if (!String(values.rejectionFeedback || "").trim())
      throw new HttpError(400, "Employer rejection feedback is required.");
  }
  if (status === "WITHDRAWN" && !String(values.withdrawalReason || "").trim())
    throw new HttpError(400, "A withdrawal reason is required.");
  if (status === "ON_HOLD") {
    if (!String(values.holdReason || "").trim())
      throw new HttpError(
        400,
        "A reason is required when an application is on hold.",
      );
  }
  if (status === "OFFER_ACCEPTED") {
    if (
      values.offeredCtc === undefined ||
      values.offeredCtc === null ||
      values.offeredCtc === ""
    )
      throw new HttpError(
        400,
        "Enter the accepted offer CTC before accepting the offer.",
      );
    if (!values.joiningDate)
      throw new HttpError(
        400,
        "Enter the expected joining date before accepting the offer.",
      );
  }
}

function assertPlacementTransition(fromValue: unknown, toValue: unknown): void {
  const from = String(fromValue || "OFFER_ACCEPTED");
  const to = String(toValue || from);
  if (!isPlacementTransitionAllowed(from, to))
    throw new HttpError(
      409,
      `Placement status cannot move from ${from.replaceAll("_", " ")} to ${to.replaceAll("_", " ")}.`,
    );
}

function assertApplicationTransition(
  fromValue: unknown,
  toValue: unknown,
  allowPlacementLifecycle = false,
) {
  const from = normalizeApplicationStatus(fromValue);
  const to = normalizeApplicationStatus(toValue);
  if (!isApplicationTransitionAllowed(from, to, allowPlacementLifecycle))
    throw new HttpError(
      409,
      `Application status cannot move from ${from.replaceAll("_", " ")} to ${to.replaceAll("_", " ")}.`,
    );
}

async function recordApplicationActivity(
  db: Awaited<ReturnType<typeof getDb>>,
  user: CurrentUser,
  applicationId: ObjectId,
  input: {
    action: string;
    fromStatus?: string;
    toStatus?: string;
    details: string;
    changes?: Record<string, unknown>;
  },
) {
  await db.collection("applicationActivities").insertOne({
    tenantId: new ObjectId(user.tenantId),
    applicationId,
    actorId: new ObjectId(user.id),
    ...input,
    createdAt: new Date(),
  });
}

async function moveApplicationStatus(
  db: Awaited<ReturnType<typeof getDb>>,
  user: CurrentUser,
  application: Record<string, unknown> & { _id: ObjectId },
  nextStatus: string,
  details: string,
  changes: Record<string, unknown> = {},
  allowPlacementLifecycle = false,
  persistFields: Record<string, unknown> = {},
) {
  const fromStatus = normalizeApplicationStatus(application.status);
  const toStatus = normalizeApplicationStatus(nextStatus);
  if (fromStatus === toStatus) return;
  assertApplicationTransition(fromStatus, toStatus, allowPlacementLifecycle);
  const now = new Date();
  const statusFields: Record<string, unknown> = {
    ...persistFields,
    status: toStatus,
    updatedAt: now,
    updatedBy: new ObjectId(user.id),
  };
  if (toStatus === "OFFER_RECEIVED") statusFields.offerReceivedAt = now;
  if (toStatus === "OFFER_ACCEPTED") statusFields.offerAcceptedAt = now;
  const statusFilter: Record<string, unknown> = {
    _id: application._id,
    tenantId: new ObjectId(user.tenantId),
  };
  if (application.status !== undefined)
    statusFilter.status = application.status;
  const result = await db
    .collection("applications")
    .updateOne(statusFilter, { $set: statusFields });
  if (result.matchedCount !== 1)
    throw new HttpError(
      409,
      "This application changed while the update was being saved. Refresh and try again.",
    );
  await recordApplicationActivity(db, user, application._id, {
    action: "APPLICATION_STATUS_CHANGED",
    fromStatus,
    toStatus,
    details,
    changes,
  });
}

function parseOptionalDate(value: unknown, label: string): Date | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" && !(value instanceof Date))
    throw new HttpError(400, `${label} is invalid.`);
  const parsed = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(parsed.getTime()))
    throw new HttpError(400, `${label} is invalid.`);
  return parsed;
}

async function ensurePlacementForAcceptedApplication(
  db: Awaited<ReturnType<typeof getDb>>,
  user: CurrentUser,
  application: Record<string, unknown> & { _id: ObjectId },
) {
  const tenantId = new ObjectId(user.tenantId);
  const joiningDate = parseOptionalDate(
    application.joiningDate,
    "Joining date",
  );
  const offeredCtc = Number(application.offeredCtc);
  if (!joiningDate || !Number.isFinite(offeredCtc) || offeredCtc < 0)
    throw new HttpError(
      400,
      "An accepted offer requires a valid offered CTC and joining date.",
    );
  const now = new Date();
  await db.collection("placements").updateOne(
    { tenantId, applicationId: application._id },
    {
      $set: {
        candidateJourneyId: application.candidateJourneyId,
        candidateId: application.candidateId,
        companyName: application.companyName || "Company",
        designation: application.roleTitle || "Role",
        ctc: offeredCtc,
        joiningDate,
        updatedAt: now,
        updatedBy: new ObjectId(user.id),
      },
      $setOnInsert: {
        tenantId,
        applicationId: application._id,
        status: "OFFER_ACCEPTED",
        createdAt: now,
        createdBy: new ObjectId(user.id),
      },
    },
    { upsert: true },
  );
  const placement = await db
    .collection("placements")
    .findOne(
      { tenantId, applicationId: application._id },
      { projection: { _id: 1 } },
    );
  if (!placement)
    throw new Error(
      "The accepted offer placement record could not be created.",
    );
  await db
    .collection("applications")
    .updateOne(
      { _id: application._id, tenantId },
      { $set: { placementId: placement._id, updatedAt: now } },
    );
  if (application.candidateJourneyId instanceof ObjectId) {
    const journey = await db
      .collection("candidateJourneys")
      .findOne({ _id: application.candidateJourneyId, tenantId });
    if (journey) {
      const milestones = Array.isArray(journey.milestones)
        ? (journey.milestones as Record<string, unknown>[]).map((milestone) =>
            milestone.key === "placement"
              ? { ...milestone, status: "COMPLETED" }
              : milestone,
          )
        : [];
      await db.collection("candidateJourneys").updateOne(
        { _id: journey._id, tenantId },
        {
          $set: {
            currentStage: "OFFER_PLACEMENT",
            milestones,
            journeyCompletionPercentage: calculateJourneyCompletion(
              milestones as never,
            ),
            updatedAt: now,
          },
        },
      );
    }
  }
  return placement._id as ObjectId;
}

async function validateReferences(
  resource: ResourceName,
  data: Record<string, unknown>,
  db: Awaited<ReturnType<typeof getDb>>,
  currentId?: string,
  tenantId?: string,
) {
  const lookup = async (
    collection: string,
    field: string,
    label: string,
    extra: Record<string, unknown> = {},
  ) => {
    if (data[field] === undefined || data[field] === "" || data[field] === null)
      return;
    const id = requireObjectId(data[field], label);
    const found = await db.collection(collection).findOne(
      {
        _id: id,
        ...(tenantId ? { tenantId: new ObjectId(tenantId) } : {}),
        ...extra,
      },
      { projection: { _id: 1 } },
    );
    if (!found)
      throw new HttpError(400, `${label} was not found or is unavailable.`);
    data[field] = id;
  };

  if (resource === "candidates") {
    if (data.programmeId === "") delete data.programmeId;
    await lookup("programmes", "programmeId", "Programme", {
      status: "ACTIVE",
    });
  }
  if (resource === "batches") {
    await lookup("programmes", "programmeId", "Programme", {
      status: "ACTIVE",
    });
    if (
      data.startDate &&
      data.endDate &&
      new Date(String(data.endDate)) < new Date(String(data.startDate))
    )
      throw new HttpError(
        400,
        "Batch end date must be on or after its start date.",
      );
    if (currentId && data.capacity !== undefined) {
      const existing = await db.collection("batches").findOne(
        {
          _id: new ObjectId(currentId),
          ...(tenantId ? { tenantId: new ObjectId(tenantId) } : {}),
        },
        { projection: { enrolledCount: 1 } },
      );
      if (Number(data.capacity) < Number(existing?.enrolledCount || 0))
        throw new HttpError(
          400,
          "Capacity cannot be lower than the current active enrolment count.",
        );
    }
  }
  if (resource === "trainingSessions" || resource === "assessments") {
    await lookup("batches", "batchId", "Batch", {
      status: { $in: ["UPCOMING", "ACTIVE"] },
    });
  }
  if (resource === "jobOpenings" || resource === "companyContacts")
    await lookup("companies", "companyId", "Company", {
      status: { $ne: "ARCHIVED" },
    });
  if (resource === "applications") {
    // New applications must target an active journey and open role. Existing
    // applications may be updated after a journey or opening has closed; the
    // link itself is immutable after creation so historical snapshots remain true.
    await lookup(
      "candidateJourneys",
      "candidateJourneyId",
      "Candidate journey",
      currentId ? {} : { status: "ACTIVE" },
    );
    await lookup(
      "jobOpenings",
      "jobOpeningId",
      "Job opening",
      currentId
        ? {}
        : {
            status: "OPEN",
          },
    );
  }
  if (resource === "interviews")
    await lookup("applications", "applicationId", "Application");
  if (resource === "applications" && data.followUpOwnerId) {
    const owner = await db.collection("users").findOne(
      {
        _id: requireObjectId(data.followUpOwnerId, "Follow-up owner"),
        ...(tenantId ? { tenantId: new ObjectId(tenantId) } : {}),
        role: { $in: ["TENANT_ADMIN", "ADMIN", "RECRUITER", "TRAINER"] },
        status: "ACTIVE",
      },
      { projection: { _id: 1 } },
    );
    if (!owner)
      throw new HttpError(
        400,
        "Select an active Admin, Recruiter or Trainer as the follow-up owner.",
      );
  }
  if (resource === "placements" && data.applicationId)
    await lookup("applications", "applicationId", "Application");
  if (resource === "placements")
    await lookup(
      "candidateJourneys",
      "candidateJourneyId",
      "Candidate journey",
      { status: { $in: ["ACTIVE", "COMPLETED"] } },
    );
}

async function validateCandidateConfigurationValues(
  data: Record<string, unknown>,
  db: Awaited<ReturnType<typeof getDb>>,
  tenantId?: string,
) {
  const groups = [
    {
      field: "highestQualification",
      category: "QUALIFICATION",
      label: "Qualification",
    },
    {
      field: "specialization",
      category: "SPECIALIZATION",
      label: "Specialisation",
    },
    {
      field: "certifications",
      category: "CERTIFICATION",
      label: "Additional certificate",
    },
    { field: "targetRoles", category: "TARGET_ROLE", label: "Target job role" },
    { field: "keySkills", category: "KEY_SKILL", label: "Key skill" },
  ];
  for (const group of groups) {
    const rawValues: unknown[] = Array.isArray(data[group.field])
      ? (data[group.field] as unknown[])
      : data[group.field] == null || data[group.field] === ""
        ? []
        : [data[group.field]];
    if (
      group.field === "highestQualification" ||
      group.field === "specialization"
    ) {
      for (const education of Array.isArray(data.education)
        ? (data.education as Record<string, unknown>[])
        : [])
        rawValues.push(
          education[
            group.field === "highestQualification"
              ? "qualification"
              : "specialization"
          ],
        );
    }
    const values = [
      ...new Set(
        rawValues
          .filter((value) => value != null && String(value).trim())
          .map(String),
      ),
    ];
    if (!values.length) continue;
    const active = await db
      .collection("appConfigOptions")
      .find(
        {
          ...(tenantId ? { tenantId: new ObjectId(tenantId) } : {}),
          category: group.category,
          status: "ACTIVE",
          value: { $in: values },
        },
        { projection: { value: 1 } },
      )
      .toArray();
    const allowed = new Set(active.map((item) => String(item.value)));
    if (values.some((value) => !allowed.has(value)))
      throw new HttpError(
        400,
        `One or more ${group.label.toLowerCase()} values are no longer active. Refresh the form and choose an active option.`,
      );
  }
}

function convertRefs(resource: ResourceName, data: Record<string, unknown>) {
  const fields: Record<ResourceName, string[]> = {
    candidates: ["programmeId"],
    programmes: [],
    batches: ["programmeId"],
    trainingSessions: ["batchId"],
    assessments: ["batchId"],
    companies: [],
    companyContacts: ["companyId"],
    jobOpenings: ["companyId"],
    applications: ["candidateJourneyId", "jobOpeningId", "followUpOwnerId"],
    interviews: ["applicationId", "candidateJourneyId", "interviewerId"],
    placements: ["candidateJourneyId", "applicationId"],
  };
  for (const field of fields[resource]) {
    const value = data[field];
    if (field === "followUpOwnerId" && value === "") {
      data[field] = null;
      continue;
    }
    if (typeof value === "string" && ObjectId.isValid(value))
      data[field] = new ObjectId(value);
  }
  return data;
}

async function scopeFilter(resource: ResourceName, user: CurrentUser) {
  if (resource === "candidates" && user.role === "TRAINER") {
    return {
      _id: { $in: await getTrainerCandidateIds(user) },
      status: { $ne: "ARCHIVED" },
    };
  }
  if (resource === "batches" && user.role === "TRAINER") {
    const batchIds = await getTrainerBatchIds(user);
    return { _id: { $in: batchIds }, status: { $in: ["ACTIVE", "UPCOMING"] } };
  }
  if (
    ["trainingSessions", "assessments"].includes(resource) &&
    user.role === "TRAINER"
  ) {
    const batchIds = await getTrainerBatchIds(user);
    return { batchId: { $in: batchIds } };
  }
  if (resource === "applications" && user.role === "TRAINER") {
    const journeyIds = await getTrainerCandidateJourneyIds(user);
    return { candidateJourneyId: { $in: journeyIds } };
  }
  if (resource === "interviews" && user.role === "INTERVIEWER")
    return { interviewerId: new ObjectId(user.id) };
  return {};
}

export async function listResource(
  resourceInput: string,
  user: CurrentUser,
  search = "",
  page = 1,
  pageSize = 20,
) {
  const resource = assertResource(resourceInput);
  if (adminOnly.includes(resource) && !isAdmin(user))
    throw new HttpError(403, "Admin access required.");

  if (
    resource === "companies" ||
    resource === "jobOpenings" ||
    resource === "applications"
  ) {
    if (!isAdmin(user) && user.role !== "RECRUITER" && user.role !== "TRAINER")
      throw new HttpError(
        403,
        "You do not have permission to view recruitment records.",
      );
  } else if (resource === "interviews") {
    if (
      !isAdmin(user) &&
      user.role !== "RECRUITER" &&
      user.role !== "INTERVIEWER"
    )
      throw new HttpError(
        403,
        "You do not have permission to view interviews.",
      );
  } else if (
    ["candidates", "batches", "trainingSessions", "assessments"].includes(
      resource,
    )
  ) {
    if (
      !isAdmin(user) &&
      user.role !== "TRAINER" &&
      !(resource === "candidates" && user.role === "RECRUITER") &&
      !(resource === "batches" && user.role === "RECRUITER")
    )
      throw new HttpError(
        403,
        "You do not have permission to view this resource.",
      );
  } else if (user.role !== "ADMIN" && user.role !== "RECRUITER") {
    throw new HttpError(
      403,
      "You do not have permission to view this resource.",
    );
  }
  const db = await getDb();
  const filter: Record<string, unknown> = {
    ...tenantScope(user),
    ...(await scopeFilter(resource, user)),
  };
  // Archived records remain in MongoDB for history/audit, but should not be
  // mixed into active operational lists or selectable dropdown sources.
  if (filter.status === undefined) filter.status = { $ne: "ARCHIVED" };
  if (search.trim()) {
    const escaped = search
      .trim()
      .slice(0, 80)
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "i");
    const fields: Record<ResourceName, string[]> = {
      candidates: ["fullName", "primaryEmail", "primaryPhone", "targetRoles"],
      programmes: ["name", "code"],
      batches: ["name", "code"],
      trainingSessions: ["title", "topic"],
      assessments: ["title", "category"],
      companies: ["name"],
      companyContacts: ["name", "email", "phone", "contactType"],
      jobOpenings: ["title", "location"],
      applications: ["status"],
      interviews: ["roundName", "status"],
      placements: ["companyName", "designation"],
    };
    filter.$or = fields[resource].map((field) => ({ [field]: regex }));
  }
  const collection = db.collection(collections[resource]);
  const total = await collection.countDocuments(filter);
  const trainerProjection =
    user.role === "TRAINER" && resource === "companies"
      ? {
          name: 1,
          relationshipType: 1,
          website: 1,
          location: 1,
          status: 1,
          createdAt: 1,
          updatedAt: 1,
        }
      : user.role === "TRAINER" && resource === "jobOpenings"
        ? {
            companyId: 1,
            companyName: 1,
            title: 1,
            location: 1,
            employmentType: 1,
            requiredExperienceMin: 1,
            requiredExperienceMax: 1,
            vacancies: 1,
            status: 1,
            description: 1,
            createdAt: 1,
            updatedAt: 1,
          }
        : undefined;
  const docs = await collection
    .find(
      filter,
      trainerProjection ? { projection: trainerProjection } : undefined,
    )
    .sort({ updatedAt: -1, createdAt: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .toArray();
  let items: unknown[];
  if (resource === "candidates") {
    const ids = docs.map((doc) => doc._id);
    const trainerJourneyIds =
      user.role === "TRAINER"
        ? await getTrainerCandidateJourneyIds(user)
        : null;
    const journeys = await db
      .collection("candidateJourneys")
      .find(
        {
          tenantId: new ObjectId(user.tenantId),
          candidateId: { $in: ids },
          status: { $ne: "ARCHIVED" },
          ...(trainerJourneyIds ? { _id: { $in: trainerJourneyIds } } : {}),
        },
        {
          projection: {
            candidateId: 1,
            currentStage: 1,
            journeyCompletionPercentage: 1,
            status: 1,
            batchId: 1,
            updatedAt: 1,
          },
        },
      )
      .sort({ updatedAt: -1 })
      .toArray();
    journeys.sort(
      (a, b) =>
        Number(b.status === "ACTIVE") - Number(a.status === "ACTIVE") ||
        new Date(b.updatedAt || 0).getTime() -
          new Date(a.updatedAt || 0).getTime(),
    );
    const byCandidate = new Map(
      journeys.map((journey) => [String(journey.candidateId), journey]),
    );
    items = docs.map((doc) => {
      const journey = byCandidate.get(String(doc._id));
      return {
        ...candidateDto(doc, user.role),
        journeyId: journey ? String(journey._id) : null,
        batchId: journey?.batchId ? String(journey.batchId) : null,
        currentStage: journey?.currentStage || "REGISTRATION_ASSESSMENT",
        journeyCompletionPercentage: journey?.journeyCompletionPercentage || 0,
        journeyStatus: journey?.status || null,
      };
    });
  } else if (resource === "applications") {
    const journeyIds = docs
      .map((doc) => doc.candidateJourneyId)
      .filter((id) => id instanceof ObjectId);
    const openingIds = docs
      .map((doc) => doc.jobOpeningId)
      .filter((id) => id instanceof ObjectId);
    const [journeys, openings] = await Promise.all([
      journeyIds.length
        ? db
            .collection("candidateJourneys")
            .find(
              {
                tenantId: new ObjectId(user.tenantId),
                _id: { $in: journeyIds },
              },
              { projection: { candidateId: 1, batchId: 1 } },
            )
            .toArray()
        : Promise.resolve([]),
      openingIds.length
        ? db
            .collection("jobOpenings")
            .find(
              {
                tenantId: new ObjectId(user.tenantId),
                _id: { $in: openingIds },
              },
              { projection: { title: 1, companyId: 1 } },
            )
            .toArray()
        : Promise.resolve([]),
    ]);
    const candidateIds = journeys
      .map((journey) => journey.candidateId as ObjectId)
      .filter((id) => id instanceof ObjectId);
    const companyIds = openings
      .map((opening) => opening.companyId as ObjectId)
      .filter((id) => id instanceof ObjectId);
    const ownerIds = docs
      .map((doc) => doc.followUpOwnerId as ObjectId)
      .filter((id) => id instanceof ObjectId);
    const [candidates, companies, owners] = await Promise.all([
      candidateIds.length
        ? db
            .collection("candidates")
            .find(
              {
                tenantId: new ObjectId(user.tenantId),
                _id: { $in: candidateIds },
              },
              { projection: { fullName: 1 } },
            )
            .toArray()
        : Promise.resolve([]),
      companyIds.length
        ? db
            .collection("companies")
            .find(
              {
                tenantId: new ObjectId(user.tenantId),
                _id: { $in: companyIds },
              },
              { projection: { name: 1 } },
            )
            .toArray()
        : Promise.resolve([]),
      ownerIds.length
        ? db
            .collection("users")
            .find(
              {
                tenantId: new ObjectId(user.tenantId),
                _id: { $in: ownerIds },
                status: "ACTIVE",
              },
              { projection: { name: 1 } },
            )
            .toArray()
        : Promise.resolve([]),
    ]);
    const journeyById = new Map(
      journeys.map((item) => [String(item._id), item]),
    );
    const openingById = new Map(
      openings.map((item) => [String(item._id), item]),
    );
    const candidateById = new Map(
      candidates.map((item) => [String(item._id), item]),
    );
    const companyById = new Map(
      companies.map((item) => [String(item._id), item]),
    );
    const ownerById = new Map(owners.map((item) => [String(item._id), item]));
    items = docs.map((doc) => {
      const journey = journeyById.get(String(doc.candidateJourneyId));
      const opening = openingById.get(String(doc.jobOpeningId));
      const candidate = journey
        ? candidateById.get(String(journey.candidateId))
        : undefined;
      const company = opening
        ? companyById.get(String(opening.companyId))
        : undefined;
      return serialize({
        ...doc,
        // Recruitment applications inherit their cohort from the candidate journey.
        // Snapshot this value in the API response so batch operations and filters
        // don't depend on an optional denormalized applications.batchId field.
        batchId: journey?.batchId || doc.batchId || null,
        candidateName: candidate?.fullName || "Candidate",
        roleTitle: doc.roleTitle || opening?.title || "Role",
        companyName: doc.companyName || company?.name || "Company",
        followUpOwnerName: doc.followUpOwnerId
          ? ownerById.get(String(doc.followUpOwnerId))?.name || "Inactive user"
          : "Unassigned",
      });
    });
  } else if (resource === "companies") {
    items = docs.map((doc) =>
      serialize({
        ...doc,
        relationshipType: doc.relationshipType || "EMPLOYER",
      }),
    );
  } else if (resource === "jobOpenings") {
    const companyIds = docs
      .map((doc) => doc.companyId as ObjectId)
      .filter((value) => value instanceof ObjectId);
    const companies = companyIds.length
      ? await db
          .collection("companies")
          .find(
            { tenantId: new ObjectId(user.tenantId), _id: { $in: companyIds } },
            { projection: { name: 1 } },
          )
          .toArray()
      : [];
    const companyById = new Map(
      companies.map((company) => [String(company._id), company.name]),
    );
    items = docs.map((doc) =>
      serialize({
        ...doc,
        vacancies: Number(doc.vacancies || 1),
        companyName:
          doc.companyName ||
          companyById.get(String(doc.companyId)) ||
          "Company",
      }),
    );
  } else items = docs.map((doc) => serialize(doc));
  return { items, total, page, pageSize, pages: Math.ceil(total / pageSize) };
}

export async function createResource(
  resourceInput: string,
  body: unknown,
  user: CurrentUser,
) {
  const resource = assertResource(resourceInput);
  if (resource === "placements")
    throw new HttpError(
      403,
      "Placement records are created automatically when an application offer is accepted.",
    );
  const canWrite =
    isAdmin(user) ||
    (resource === "candidates" && user.role === "RECRUITER") ||
    (recruiterResources.includes(resource) && user.role === "RECRUITER") ||
    (resource === "applications" && user.role === "TRAINER") ||
    (resource === "interviews" && user.role === "INTERVIEWER") ||
    (trainerCreatable.includes(resource) && user.role === "TRAINER");
  if (!canWrite)
    throw new HttpError(
      403,
      "You do not have permission to create this resource.",
    );
  const shape = resourceSchemas[resource] as z.ZodObject<z.ZodRawShape>;
  const parsed = shape.safeParse(body);
  if (!parsed.success)
    throw new HttpError(
      400,
      parsed.error.issues[0]?.message || "Invalid request data.",
    );
  const data = convertRefs(resource, parsed.data as Record<string, unknown>);
  const db = await getDb();
  await validateReferences(resource, data, db, undefined, user.tenantId);
  if (resource === "candidates")
    await validateCandidateConfigurationValues(data, db, user.tenantId);
  if (resource === "candidates") {
    const tenant = await db
      .collection("tenants")
      .findOne({ _id: new ObjectId(user.tenantId) });
    const activeCandidates = await db.collection("candidates").countDocuments({
      tenantId: new ObjectId(user.tenantId),
      status: { $ne: "ARCHIVED" },
    });
    if (
      activeCandidates >= Number(tenant?.subscription?.candidatesLimit || 100)
    )
      throw new HttpError(
        402,
        "Your plan candidate limit has been reached. Upgrade your subscription to register more candidates.",
      );
    const result = await createCandidate(data as never, user);
    await audit({
      tenantId: user.tenantId,
      actorId: user.id,
      action: "CREATE",
      entityType: "candidate",
      entityId: result.candidateId,
      summary: "Registered a candidate.",
    });
    return result;
  }
  if (resource === "trainingSessions" || resource === "assessments") {
    await assertTrainerOwnsBatch(user, String(data.batchId));
  }
  if (resource === "interviews" && data.interviewerId) {
    const interviewer = await db.collection("users").findOne({
      _id: data.interviewerId,
      tenantId: new ObjectId(user.tenantId),
      role: "INTERVIEWER",
      status: "ACTIVE",
    });
    if (!interviewer)
      throw new HttpError(
        400,
        "Selected interviewer is not an active interviewer in this tenant.",
      );
  }
  if (resource === "applications") {
    const journeyId = String(data.candidateJourneyId);
    if (user.role === "TRAINER")
      await assertTrainerOwnsCandidateJourney(user, journeyId);
    const initialStatus = normalizeApplicationStatus(data.status || "APPLIED");
    if (initialStatus !== "APPLIED")
      throw new HttpError(
        400,
        "New applications must start at Applied. Progress them through the application status workflow after creation.",
      );
    data.status = "APPLIED";
    validateApplicationOutcome(initialStatus, data);
    data.nextFollowUpAt = parseFollowUpDate(data.nextFollowUpAt);
    const journey = await db.collection("candidateJourneys").findOne(
      {
        _id: new ObjectId(journeyId),
        tenantId: new ObjectId(user.tenantId),
        status: "ACTIVE",
      },
      { projection: { candidateId: 1, programmeId: 1 } },
    );
    if (!journey)
      throw new HttpError(400, "The selected candidate journey is not active.");
    const candidate = await db.collection("candidates").findOne(
      {
        _id: journey.candidateId,
        tenantId: new ObjectId(user.tenantId),
        status: { $ne: "ARCHIVED" },
      },
      {
        projection: {
          totalExperienceCalculatedYears: 1,
          totalExperienceDeclaredYears: 1,
        },
      },
    );
    const opening = await db.collection("jobOpenings").findOne({
      _id: requireObjectId(data.jobOpeningId, "Job opening"),
      tenantId: new ObjectId(user.tenantId),
      status: "OPEN",
    });
    const company = opening?.companyId
      ? await db.collection("companies").findOne(
          {
            _id: opening.companyId,
            tenantId: new ObjectId(user.tenantId),
            status: { $ne: "ARCHIVED" },
          },
          { projection: { name: 1 } },
        )
      : null;
    if (!candidate || !opening || !company)
      throw new HttpError(
        400,
        "Candidate, job opening or company is no longer available.",
      );
    const enrollment = await db.collection("batchEnrollments").findOne(
      {
        tenantId: new ObjectId(user.tenantId),
        candidateJourneyId: journey._id,
        status: "ACTIVE",
      },
      { projection: { batchId: 1 } },
    );
    data.candidateId = journey.candidateId;
    data.programmeId = journey.programmeId || undefined;
    if (enrollment?.batchId) data.batchId = enrollment.batchId;
    data.companyName = String(company.name || "");
    data.roleTitle = String(opening.title || "");
    data.requiredExperienceMin = opening.requiredExperienceMin;
    data.requiredExperienceMax = opening.requiredExperienceMax;
    data.candidateExperienceYears = Number(
      candidate.totalExperienceCalculatedYears ??
        candidate.totalExperienceDeclaredYears ??
        0,
    );
    data.recruiterId = new ObjectId(user.id);
    if (data.followUpOwnerId && !data.nextFollowUpAt)
      throw new HttpError(
        400,
        "A follow-up date is required when assigning a follow-up owner.",
      );
    data.followUpOwnerId = data.nextFollowUpAt
      ? data.followUpOwnerId || new ObjectId(user.id)
      : undefined;
    data.joiningDate = parseOptionalDate(data.joiningDate, "Joining date");
  }
  if (resource === "jobOpenings") {
    const company = await db.collection("companies").findOne(
      {
        _id: requireObjectId(data.companyId, "Company"),
        tenantId: new ObjectId(user.tenantId),
        status: { $ne: "ARCHIVED" },
      },
      { projection: { name: 1 } },
    );
    if (!company)
      throw new HttpError(400, "The selected company is no longer available.");
    data.companyName = String(company.name || "Company");
  }
  if (resource === "companyContacts") {
    const company = await db.collection("companies").findOne(
      {
        _id: requireObjectId(data.companyId, "Company"),
        tenantId: new ObjectId(user.tenantId),
        status: { $ne: "ARCHIVED" },
      },
      { projection: { name: 1 } },
    );
    if (!company)
      throw new HttpError(400, "The selected company is no longer available.");
    data.companyName = String(company.name || "Company");
  }
  if (resource === "interviews") {
    const application = await db.collection("applications").findOne({
      _id: requireObjectId(data.applicationId, "Application"),
      tenantId: new ObjectId(user.tenantId),
    });
    if (!application)
      throw new HttpError(
        400,
        "The linked application is no longer available.",
      );
    if (
      normalizeApplicationStatus(application.status) === "OFFER_ACCEPTED" ||
      [
        "PLACED",
        "PLACEMENT_DROPPED",
        "REJECTED",
        "WITHDRAWN",
        "CLOSED",
      ].includes(normalizeApplicationStatus(application.status))
    )
      throw new HttpError(
        409,
        "An interview cannot be added to an application that has already reached an outcome.",
      );
    if (String(data.status || "SCHEDULED") !== "SCHEDULED")
      throw new HttpError(
        400,
        "New interview rounds must start as Scheduled. Record the outcome after the round takes place.",
      );
    data.candidateJourneyId = application.candidateJourneyId;
    data.companyName = application.companyName || data.companyName || "";
    data.clientOrganization =
      application.companyName || data.clientOrganization || "";
    data.nextFollowUpAt = undefined;
    const currentStatus = normalizeApplicationStatus(application.status);
    if (
      currentStatus !== "INTERVIEW_SCHEDULED" &&
      currentStatus !== "INTERVIEW_IN_PROGRESS"
    )
      assertApplicationTransition(currentStatus, "INTERVIEW_SCHEDULED");
  }
  if (resource === "batches") {
    const trainerId = String(data.responsibleTrainerId || "");
    if (trainerId) {
      if (!ObjectId.isValid(trainerId))
        throw new HttpError(400, "Invalid trainer selection.");
      const trainer = await db.collection("users").findOne({
        _id: new ObjectId(trainerId),
        tenantId: new ObjectId(user.tenantId),
        role: "TRAINER",
        status: "ACTIVE",
      });
      if (!trainer)
        throw new HttpError(
          400,
          "Selected trainer is not an active trainer account.",
        );
    }
  }
  const now = new Date();
  const document = {
    tenantId: new ObjectId(user.tenantId),
    ...data,
    ...(resource === "batches" ? { enrolledCount: 0 } : {}),
    createdAt: now,
    updatedAt: now,
    createdBy: new ObjectId(user.id),
    updatedBy: new ObjectId(user.id),
  };
  let insertedId: ObjectId;
  try {
    if (resource === "interviews") {
      const created = await Interview.create(document);
      insertedId = new ObjectId(String(created._id));
    } else {
      const result = await db
        .collection(collections[resource])
        .insertOne(document);
      insertedId = result.insertedId;
    }
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code: number }).code === 11000
    )
      throw new HttpError(
        409,
        "A record with this code or identifier already exists.",
      );
    throw error;
  }
  try {
    if (resource === "batches" && data.responsibleTrainerId) {
      await db.collection("batchTrainerAssignments").insertOne({
        tenantId: new ObjectId(user.tenantId),
        batchId: insertedId,
        trainerId: new ObjectId(String(data.responsibleTrainerId)),
        status: "ACTIVE",
        assignedAt: now,
        assignedBy: new ObjectId(user.id),
      });
    }
    if (resource === "applications") {
      await db.collection("applicationActivities").insertOne({
        tenantId: new ObjectId(user.tenantId),
        applicationId: insertedId,
        actorId: new ObjectId(user.id),
        action: "APPLICATION_CREATED",
        toStatus: String(data.status || "APPLIED"),
        details: "Application created.",
        createdAt: now,
      });
    }
    if (resource === "interviews") {
      const application = await db.collection("applications").findOne({
        _id: requireObjectId(data.applicationId, "Application"),
        tenantId: new ObjectId(user.tenantId),
      });
      if (
        application &&
        normalizeApplicationStatus(application.status) !== "INTERVIEW_SCHEDULED"
      ) {
        await moveApplicationStatus(
          db,
          user,
          application as Record<string, unknown> & { _id: ObjectId },
          "INTERVIEW_SCHEDULED",
          `Interview round scheduled: ${String(data.roundName)}.`,
          { interviewId: insertedId.toString(), roundName: data.roundName },
        );
      }
    }
    await audit({
      tenantId: user.tenantId,
      actorId: user.id,
      action: "CREATE",
      entityType: resource,
      entityId: insertedId.toString(),
      summary: `Created ${resource}.`,
    });
  } catch (error) {
    if (resource === "batches")
      await db.collection("batches").deleteOne({ _id: insertedId });
    throw error;
  }
  return { id: insertedId.toString() };
}

/**
 * Builds a PATCH schema from an existing Zod object.
 *
 * Unlike .partial(), this also works with Zod 4 object
 * schemas containing superRefine() validations.
 *
 * Individual field validations are preserved.
 */
function createPartialPatchSchema(schema: z.ZodObject<z.ZodRawShape>) {
  const partialShape = Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => [
      key,
      (field as z.ZodType).optional(),
    ]),
  ) as z.ZodRawShape;

  return z.object(partialShape);
}

export async function updateResource(
  resourceInput: string,
  id: string,
  body: unknown,
  user: CurrentUser,
) {
  const resource = assertResource(resourceInput);
  const canWrite =
    isAdmin(user) ||
    (resource === "candidates" && user.role === "RECRUITER") ||
    (recruiterResources.includes(resource) && user.role === "RECRUITER") ||
    (resource === "applications" && user.role === "TRAINER") ||
    (resource === "interviews" && user.role === "INTERVIEWER") ||
    (trainerCreatable.includes(resource) && user.role === "TRAINER");
  if (!canWrite)
    throw new HttpError(
      403,
      "You do not have permission to update this resource.",
    );
  if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid record ID.");
  const shape = resourceSchemas[resource] as z.ZodObject<z.ZodRawShape>;
  const patchSchema = createPartialPatchSchema(shape);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success)
    throw new HttpError(
      400,
      parsed.error.issues[0]?.message || "Invalid request data.",
    );
  const data = convertRefs(resource, parsed.data as Record<string, unknown>);
  const db = await getDb();
  const existing = await db
    .collection(collections[resource])
    .findOne({ _id: new ObjectId(id), ...tenantScope(user) });
  if (!existing) throw new HttpError(404, "Record not found.");

  const existingRecord = existing as unknown as Record<string, unknown>;
  let applicationFollowUpChanged = false;
  if (resource === "applications" && user.role === "TRAINER") {
    await assertTrainerOwnsCandidateJourney(
      user,
      existingRecord.candidateJourneyId as ObjectId,
    );
  }

  // Validate training session time range using
  // both existing values and the PATCH payload.
  if (resource === "trainingSessions") {
    const startTime =
      data.startTime !== undefined ? data.startTime : existingRecord.startTime;

    const endTime =
      data.endTime !== undefined ? data.endTime : existingRecord.endTime;

    if (
      typeof startTime === "string" &&
      startTime &&
      typeof endTime === "string" &&
      endTime &&
      endTime <= startTime
    ) {
      throw new HttpError(400, "End time must be later than start time.");
    }
  }

  // Validate job opening CTC range using
  // existing values and newly supplied values.
  if (resource === "jobOpenings") {
    const minCtc =
      data.minCtc !== undefined ? data.minCtc : existingRecord.minCtc;

    const maxCtc =
      data.maxCtc !== undefined ? data.maxCtc : existingRecord.maxCtc;

    if (
      typeof minCtc === "number" &&
      typeof maxCtc === "number" &&
      maxCtc < minCtc
    ) {
      throw new HttpError(
        400,
        "Maximum CTC must be greater than or equal to minimum CTC.",
      );
    }
    const requiredMin =
      data.requiredExperienceMin !== undefined
        ? data.requiredExperienceMin
        : existingRecord.requiredExperienceMin;
    const requiredMax =
      data.requiredExperienceMax !== undefined
        ? data.requiredExperienceMax
        : existingRecord.requiredExperienceMax;
    if (
      typeof requiredMin === "number" &&
      typeof requiredMax === "number" &&
      requiredMax < requiredMin
    )
      throw new HttpError(
        400,
        "Maximum required experience must be greater than or equal to minimum experience.",
      );
  }

  await validateReferences(resource, data, db, id, user.tenantId);
  if (resource === "jobOpenings" && data.companyId !== undefined) {
    const company = await db.collection("companies").findOne(
      {
        _id: requireObjectId(data.companyId, "Company"),
        tenantId: new ObjectId(user.tenantId),
        status: { $ne: "ARCHIVED" },
      },
      { projection: { name: 1 } },
    );
    if (!company)
      throw new HttpError(400, "The selected company is no longer available.");
    data.companyName = String(company.name || "Company");
  }
  if (resource === "companyContacts" && data.companyId !== undefined) {
    const company = await db.collection("companies").findOne(
      {
        _id: requireObjectId(data.companyId, "Company"),
        tenantId: new ObjectId(user.tenantId),
        status: { $ne: "ARCHIVED" },
      },
      { projection: { name: 1 } },
    );
    if (!company)
      throw new HttpError(400, "The selected company is no longer available.");
    data.companyName = String(company.name || "Company");
  }
  if (resource === "applications") {
    if (
      data.candidateJourneyId !== undefined &&
      String(data.candidateJourneyId) !==
        String(existingRecord.candidateJourneyId)
    )
      throw new HttpError(
        400,
        "An application cannot be moved to a different candidate journey. Create a separate application instead.",
      );
    if (
      data.jobOpeningId !== undefined &&
      String(data.jobOpeningId) !== String(existingRecord.jobOpeningId)
    )
      throw new HttpError(
        400,
        "An application cannot be moved to a different job opening. Create a separate application instead.",
      );
    if (data.candidateJourneyId !== undefined && user.role === "TRAINER")
      await assertTrainerOwnsCandidateJourney(
        user,
        requireObjectId(data.candidateJourneyId, "Candidate Journey"),
      );
    const priorStatus = normalizeApplicationStatus(existingRecord.status);
    const nextStatus = normalizeApplicationStatus(data.status ?? priorStatus);
    if (data.status !== undefined)
      assertApplicationTransition(priorStatus, nextStatus);
    const combined = { ...existingRecord, ...data } as Record<string, unknown>;
    if (data.status !== undefined && nextStatus === "ON_HOLD" && priorStatus !== "ON_HOLD") {
      const scheduledFollowUp = await db.collection("recruitmentFollowUps").findOne({
        tenantId: new ObjectId(user.tenantId),
        applicationId: new ObjectId(id),
        status: "SCHEDULED",
        scheduledAt: { $gte: new Date() },
      }, { projection: { _id: 1 } });
      const legacyDate = existingRecord.nextFollowUpAt ? new Date(existingRecord.nextFollowUpAt as string | Date) : null;
      const hasLegacyFutureFollowUp = Boolean(legacyDate && Number.isFinite(legacyDate.getTime()) && legacyDate.getTime() >= Date.now());
      if (!scheduledFollowUp && !hasLegacyFutureFollowUp)
        throw new HttpError(400, "Schedule an employer follow-up in the Follow-up command centre before placing this application on hold.");
    }
    if (
      data.status !== undefined ||
      data.nextFollowUpAt !== undefined ||
      data.offeredCtc !== undefined ||
      data.joiningDate !== undefined
    )
      validateApplicationOutcome(nextStatus, combined);
    if (
      data.status !== undefined &&
      nextStatus === "OFFER_RECEIVED" &&
      priorStatus !== "OFFER_RECEIVED"
    )
      data.offerReceivedAt = new Date();
    if (
      data.status !== undefined &&
      nextStatus === "OFFER_ACCEPTED" &&
      priorStatus !== "OFFER_ACCEPTED"
    )
      data.offerAcceptedAt = new Date();
    if (data.joiningDate !== undefined)
      data.joiningDate = parseOptionalDate(data.joiningDate, "Joining date");
    const followUpNotesChanged =
      data.followUpNotes !== undefined &&
      String(data.followUpNotes || "") !==
        String(existingRecord.followUpNotes || "");
    const priorOwnerId = existingRecord.followUpOwnerId
      ? String(existingRecord.followUpOwnerId)
      : "";
    const submittedOwnerId =
      data.followUpOwnerId !== undefined
        ? data.followUpOwnerId
          ? String(data.followUpOwnerId)
          : ""
        : priorOwnerId;
    const ownerChanged =
      data.followUpOwnerId !== undefined && submittedOwnerId !== priorOwnerId;
    if (ownerChanged && !["ADMIN", "RECRUITER"].includes(user.role))
      throw new HttpError(
        403,
        "Only Admins and Recruiters can reassign follow-up ownership.",
      );
    applicationFollowUpChanged = followUpNotesChanged || ownerChanged;
    if (data.nextFollowUpAt !== undefined) {
      const priorFollowUp = existingRecord.nextFollowUpAt
        ? new Date(existingRecord.nextFollowUpAt as string | Date)
        : null;
      const submittedFollowUp = data.nextFollowUpAt
        ? new Date(String(data.nextFollowUpAt))
        : null;
      const priorTimestamp =
        priorFollowUp && Number.isFinite(priorFollowUp.getTime())
          ? priorFollowUp.getTime()
          : null;
      const submittedTimestamp =
        submittedFollowUp && Number.isFinite(submittedFollowUp.getTime())
          ? submittedFollowUp.getTime()
          : null;
      const followUpDateChanged = priorTimestamp !== submittedTimestamp;
      applicationFollowUpChanged =
        followUpDateChanged || followUpNotesChanged || ownerChanged;
      data.nextFollowUpAt = parseFollowUpDate(
        data.nextFollowUpAt,
        !followUpDateChanged && priorTimestamp !== null,
      );
      if (followUpDateChanged && data.followUpOwnerId === undefined)
        data.followUpOwnerId = data.nextFollowUpAt
          ? new ObjectId(user.id)
          : null;
      if (!data.nextFollowUpAt && submittedOwnerId)
        throw new HttpError(
          400,
          "A follow-up owner cannot be assigned without a scheduled follow-up date.",
        );
    }
    if (
      data.followUpOwnerId !== undefined &&
      data.followUpOwnerId &&
      !combined.nextFollowUpAt &&
      data.nextFollowUpAt === undefined
    )
      throw new HttpError(
        400,
        "A follow-up date is required when assigning a follow-up owner.",
      );
  }
  if (resource === "candidates")
    await validateCandidateConfigurationValues(data, db, user.tenantId);
  if (
    resource === "interviews" &&
    user.role === "INTERVIEWER" &&
    String(existingRecord.interviewerId || "") !== user.id
  )
    throw new HttpError(404, "Interview not found.");
  if (
    resource === "interviews" &&
    data.applicationId !== undefined &&
    String(data.applicationId) !== String(existingRecord.applicationId)
  )
    throw new HttpError(
      400,
      "An interview cannot be moved to a different application.",
    );
  if (
    resource === "interviews" &&
    user.role === "INTERVIEWER" &&
    data.interviewerId !== undefined &&
    String(data.interviewerId) !== user.id
  )
    throw new HttpError(
      403,
      "You cannot reassign an interview to another interviewer.",
    );
  if (resource === "interviews" && data.interviewerId) {
    const interviewer = await db.collection("users").findOne({
      _id: data.interviewerId,
      tenantId: new ObjectId(user.tenantId),
      role: "INTERVIEWER",
      status: "ACTIVE",
    });
    if (!interviewer)
      throw new HttpError(
        400,
        "Selected interviewer is not an active interviewer in this tenant.",
      );
  }
  if (resource === "interviews") {
    const previousInterviewStatus = String(
      existingRecord.status || "SCHEDULED",
    );
    const nextInterviewStatus = String(data.status ?? previousInterviewStatus);
    if (
      nextInterviewStatus !== previousInterviewStatus &&
      previousInterviewStatus !== "SCHEDULED"
    )
      throw new HttpError(
        409,
        "An evaluated interview round cannot be changed. Create another round to continue the process.",
      );
    if (nextInterviewStatus === "ON_HOLD") {
      const holdReason = String(
        data.holdReason ?? existingRecord.holdReason ?? "",
      ).trim();
      const followUp = data.nextFollowUpAt ?? existingRecord.nextFollowUpAt;
      if (!holdReason)
        throw new HttpError(
          400,
          "A reason is required when an interview is on hold.",
        );
      if (!followUp)
        throw new HttpError(
          400,
          "Set a follow-up date when an interview is on hold.",
        );
      data.nextFollowUpAt = parseFollowUpDate(
        followUp,
        Boolean(existingRecord.nextFollowUpAt),
      );
    } else if (data.nextFollowUpAt !== undefined) {
      data.nextFollowUpAt = parseOptionalDate(
        data.nextFollowUpAt,
        "Interview follow-up date",
      );
    }
    if (nextInterviewStatus !== previousInterviewStatus) {
      const targetStatus =
        interviewOutcomeApplicationStatus(nextInterviewStatus);
      if (targetStatus && existingRecord.applicationId) {
        const linkedApplication = await db.collection("applications").findOne({
          _id: existingRecord.applicationId,
          tenantId: new ObjectId(user.tenantId),
        });
        if (linkedApplication) {
          const currentStatus = normalizeApplicationStatus(
            linkedApplication.status,
          );
          if (currentStatus !== targetStatus)
            assertApplicationTransition(currentStatus, targetStatus);
        }
      }
    }
  }
  if (resource === "placements") {
    if (
      data.applicationId !== undefined &&
      String(data.applicationId) !== String(existingRecord.applicationId || "")
    )
      throw new HttpError(
        400,
        "A placement cannot be moved to a different application.",
      );
    if (
      data.candidateJourneyId !== undefined &&
      String(data.candidateJourneyId) !==
        String(existingRecord.candidateJourneyId || "")
    )
      throw new HttpError(
        400,
        "A placement cannot be moved to a different candidate journey.",
      );
    if (data.joiningDate !== undefined)
      data.joiningDate = parseOptionalDate(data.joiningDate, "Joining date");
    if (data.joinedAt !== undefined)
      data.joinedAt = parseOptionalDate(
        data.joinedAt,
        "Joining confirmation date",
      );
    const previousPlacementStatus = String(
      existingRecord.status || "OFFER_ACCEPTED",
    );
    const nextPlacementStatus = String(data.status ?? previousPlacementStatus);
    assertPlacementTransition(previousPlacementStatus, nextPlacementStatus);
    if (
      nextPlacementStatus === "DROPPED" &&
      !String(data.dropReason ?? existingRecord.dropReason ?? "").trim()
    )
      throw new HttpError(
        400,
        "Enter a reason when a placement is marked as dropped.",
      );
    if (
      nextPlacementStatus === "JOINED" &&
      !data.joinedAt &&
      !existingRecord.joinedAt
    )
      data.joinedAt = new Date();
    if (
      previousPlacementStatus !== nextPlacementStatus &&
      existingRecord.applicationId
    ) {
      const linkedApplication = await db.collection("applications").findOne({
        _id: existingRecord.applicationId,
        tenantId: new ObjectId(user.tenantId),
      });
      if (linkedApplication) {
        const targetApplicationStatus =
          nextPlacementStatus === "JOINED"
            ? "PLACED"
            : nextPlacementStatus === "DROPPED"
              ? "PLACEMENT_DROPPED"
              : null;
        if (
          targetApplicationStatus &&
          normalizeApplicationStatus(linkedApplication.status) !==
            targetApplicationStatus
        )
          assertApplicationTransition(
            linkedApplication.status,
            targetApplicationStatus,
            true,
          );
      }
    }
  }
  if (resource === "trainingSessions" || resource === "assessments") {
    await assertTrainerOwnsBatch(user, String(existing.batchId));
    if (data.batchId) await assertTrainerOwnsBatch(user, String(data.batchId));
  }
  if (resource === "candidates" && data.employmentHistory) {
    const existingHistory = Array.isArray(existingRecord.employmentHistory)
      ? existingRecord.employmentHistory as Record<string, unknown>[]
      : [];
    data.employmentHistory = (data.employmentHistory as Record<string, unknown>[]).map((record, index) => {
      const { pfMemberId, ...safeRecord } = record;
      const existingService = existingHistory[index] || {};
      const memberId = typeof pfMemberId === "string" ? pfMemberId.trim() : "";
      if (memberId) {
        return {
          ...safeRecord,
          pfMemberIdEncrypted: encryptSensitive(memberId),
          pfMemberIdMasked: `••••${memberId.slice(-4)}`,
        };
      }
      return {
        ...safeRecord,
        ...(existingService.pfMemberIdEncrypted ? { pfMemberIdEncrypted: existingService.pfMemberIdEncrypted } : {}),
        ...(existingService.pfMemberIdMasked ? { pfMemberIdMasked: existingService.pfMemberIdMasked } : {}),
      };
    });
    data.totalExperienceCalculatedYears = calculateExperienceYears(
      data.employmentHistory as { startDate: string; endDate?: string }[],
    );
    // Recalculate visible PF data-quality warnings whenever employer history changes.
    data.pfHistoryWarnings = getPfHistoryWarnings(
      data.employmentHistory as Record<string, unknown>[],
    );
  }
  if (
    resource === "candidates" &&
    (data.pfDisclosure !== undefined || data.pfUan !== undefined)
  ) {
    const disclosure = String(
      data.pfDisclosure ??
        (existing.pf as { disclosure?: string } | undefined)?.disclosure ??
        "NO",
    );
    const uan = typeof data.pfUan === "string" ? data.pfUan.trim() : "";
    const currentPf = (existing.pf || {}) as Record<string, unknown>;
    data.pf = {
      ...currentPf,
      disclosure,
      ...(uan
        ? {
            uanEncrypted: encryptSensitive(uan),
            uanMasked: `••••${uan.slice(-4)}`,
          }
        : {}),
    };
    delete data.pfDisclosure;
    delete data.pfUan;
  }
  if (resource === "batches" && data.responsibleTrainerId !== undefined) {
    const nextTrainer = String(data.responsibleTrainerId || "");
    if (nextTrainer) {
      const valid =
        ObjectId.isValid(nextTrainer) &&
        (await db.collection("users").findOne({
          _id: new ObjectId(nextTrainer),
          tenantId: new ObjectId(user.tenantId),
          role: "TRAINER",
          status: "ACTIVE",
        }));
      if (!valid)
        throw new HttpError(
          400,
          "Selected trainer is not an active trainer account.",
        );
    }
    await db.collection("batchTrainerAssignments").updateMany(
      {
        tenantId: new ObjectId(user.tenantId),
        batchId: new ObjectId(id),
        status: "ACTIVE",
      },
      {
        $set: {
          status: "ENDED",
          endedAt: new Date(),
          endedBy: new ObjectId(user.id),
        },
      },
    );
    if (nextTrainer)
      await db.collection("batchTrainerAssignments").insertOne({
        tenantId: new ObjectId(user.tenantId),
        batchId: new ObjectId(id),
        trainerId: new ObjectId(nextTrainer),
        status: "ACTIVE",
        assignedAt: new Date(),
        assignedBy: new ObjectId(user.id),
      });
  }
  try {
    const update = {
      ...data,
      updatedAt: new Date(),
      updatedBy: new ObjectId(user.id),
    };
    if (resource === "interviews")
      await Interview.updateOne(
        { _id: new ObjectId(id), ...tenantScope(user) },
        { $set: update },
        { runValidators: true },
      );
    else if (resource === "candidates")
      await Candidate.updateOne(
        { _id: new ObjectId(id), ...tenantScope(user) },
        { $set: update },
        { runValidators: true },
      );
    else
      await db
        .collection(collections[resource])
        .updateOne(
          { _id: new ObjectId(id), ...tenantScope(user) },
          { $set: update },
        );
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code: number }).code === 11000
    )
      throw new HttpError(
        409,
        "A record with this email, code or identifier already exists.",
      );
    throw error;
  }
  if (resource === "applications") {
    const priorStatus = normalizeApplicationStatus(existingRecord.status);
    const nextStatus = normalizeApplicationStatus(data.status ?? priorStatus);
    const followUpChanged = applicationFollowUpChanged;
    await recordApplicationActivity(db, user, new ObjectId(id), {
      action:
        data.followUpOwnerId !== undefined &&
        String(data.followUpOwnerId || "") !==
          String(existingRecord.followUpOwnerId || "")
          ? "FOLLOW_UP_REASSIGNED"
          : nextStatus !== priorStatus
            ? "APPLICATION_STATUS_CHANGED"
            : followUpChanged
              ? "FOLLOW_UP_UPDATED"
              : "APPLICATION_UPDATED",
      fromStatus: priorStatus,
      toStatus: nextStatus,
      details:
        nextStatus !== priorStatus
          ? `Application status changed from ${priorStatus} to ${nextStatus}.`
          : data.followUpOwnerId !== undefined &&
              String(data.followUpOwnerId || "") !==
                String(existingRecord.followUpOwnerId || "")
            ? "Follow-up ownership reassigned."
            : followUpChanged
              ? "Application follow-up details updated."
              : "Application details updated.",
      changes: {
        ...(data.nextFollowUpAt !== undefined
          ? { nextFollowUpAt: data.nextFollowUpAt }
          : {}),
        ...(data.followUpOwnerId !== undefined
          ? { followUpOwnerId: data.followUpOwnerId }
          : {}),
        ...(data.rejectionReason !== undefined
          ? { rejectionReason: data.rejectionReason }
          : {}),
        ...(data.withdrawalReason !== undefined
          ? { withdrawalReason: data.withdrawalReason }
          : {}),
        ...(data.rejectionFeedback !== undefined
          ? { rejectionFeedback: data.rejectionFeedback }
          : {}),
        ...(data.holdReason !== undefined
          ? { holdReason: data.holdReason }
          : {}),
        ...(data.followUpNotes !== undefined
          ? { followUpNotes: data.followUpNotes }
          : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
      },
    });
    if (nextStatus === "OFFER_ACCEPTED") {
      const updatedApplication = {
        ...existingRecord,
        ...data,
        _id: new ObjectId(id),
        status: nextStatus,
      } as Record<string, unknown> & { _id: ObjectId };
      const placementId = await ensurePlacementForAcceptedApplication(
        db,
        user,
        updatedApplication,
      );
      await db
        .collection("applications")
        .updateOne(
          { _id: new ObjectId(id), tenantId: new ObjectId(user.tenantId) },
          { $set: { placementId, updatedAt: new Date() } },
        );
    }
  }
  if (resource === "interviews") {
    const priorInterviewStatus = String(existingRecord.status || "SCHEDULED");
    const nextInterviewStatus = String(data.status ?? priorInterviewStatus);
    if (nextInterviewStatus !== priorInterviewStatus) {
      const application = await db.collection("applications").findOne({
        _id: requireObjectId(existingRecord.applicationId, "Application"),
        tenantId: new ObjectId(user.tenantId),
      });
      if (application) {
        const currentApplicationStatus = normalizeApplicationStatus(
          application.status,
        );
        let targetStatus: string | null = null;
        let persistFields: Record<string, unknown> = {};
        let changes: Record<string, unknown> = {
          interviewId: id,
          roundName: existingRecord.roundName,
        };
        targetStatus = interviewOutcomeApplicationStatus(nextInterviewStatus);
        if (nextInterviewStatus === "REJECTED") {
          targetStatus = "REJECTED";
          persistFields = {
            rejectionReason: "OTHER",
            rejectionFeedback: String(
              data.outcomeNotes ??
                existingRecord.outcomeNotes ??
                data.feedback ??
                existingRecord.feedback ??
                `Did not clear interview round ${String(existingRecord.roundName || "").trim()}.`,
            ),
          };
        }
        if (nextInterviewStatus === "ON_HOLD") {
          persistFields = {
            holdReason: String(
              data.holdReason ??
                existingRecord.holdReason ??
                "Interview process paused.",
            ),
            nextFollowUpAt:
              data.nextFollowUpAt ?? existingRecord.nextFollowUpAt,
            ...(application.followUpOwnerId || application.recruiterId
              ? {
                  followUpOwnerId:
                    application.followUpOwnerId || application.recruiterId,
                }
              : {}),
          };
          changes = {
            ...changes,
            holdReason: persistFields.holdReason,
            nextFollowUpAt: persistFields.nextFollowUpAt,
          };
        }
        if (targetStatus && currentApplicationStatus !== targetStatus) {
          // A cleared round signals that the interview sequence is continuing;
          // only an explicit Offer Received action should close the interview phase.
          await moveApplicationStatus(
            db,
            user,
            application as Record<string, unknown> & { _id: ObjectId },
            targetStatus,
            `Interview ${String(existingRecord.roundName || "round")} marked ${nextInterviewStatus.replaceAll("_", " ").toLowerCase()}.`,
            changes,
            false,
            persistFields,
          );
        }
      }
    }
  }
  if (resource === "placements" && existingRecord.applicationId) {
    const previousPlacementStatus = String(
      existingRecord.status || "OFFER_ACCEPTED",
    );
    const nextPlacementStatus = String(data.status ?? previousPlacementStatus);
    if (previousPlacementStatus !== nextPlacementStatus) {
      const application = await db.collection("applications").findOne({
        _id: existingRecord.applicationId,
        tenantId: new ObjectId(user.tenantId),
      });
      if (application && nextPlacementStatus === "JOINED") {
        await moveApplicationStatus(
          db,
          user,
          application as Record<string, unknown> & { _id: ObjectId },
          "PLACED",
          "Candidate joining confirmed in the linked placement record.",
          {
            placementId: id,
            joinedAt: data.joinedAt || existingRecord.joinedAt || new Date(),
          },
          true,
        );
      }
      if (application && nextPlacementStatus === "DROPPED") {
        await moveApplicationStatus(
          db,
          user,
          application as Record<string, unknown> & { _id: ObjectId },
          "PLACEMENT_DROPPED",
          "Accepted offer was marked as dropped in the linked placement record.",
          {
            placementId: id,
            dropReason: data.dropReason || existingRecord.dropReason,
          },
          true,
        );
      }
    }
  }
  if (resource === "candidates")
    await db.collection("candidateActivities").insertOne({
      tenantId: new ObjectId(user.tenantId),
      candidateId: new ObjectId(id),
      actorId: new ObjectId(user.id),
      action: "PROFILE_UPDATED",
      description: "Candidate profile updated.",
      createdAt: new Date(),
    });
  await audit({
    tenantId: user.tenantId,
    actorId: user.id,
    action: "UPDATE",
    entityType: resource,
    entityId: id,
    summary: `Updated ${resource}.`,
  });
  return { success: true };
}

export async function archiveResource(
  resourceInput: string,
  id: string,
  user: CurrentUser,
) {
  const resource = assertResource(resourceInput);
  if (!isAdmin(user)) throw new HttpError(403, "Admin access required.");
  if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid record ID.");
  const db = await getDb();
  if (resource === "batches") {
    const activeCount = await db.collection("batchEnrollments").countDocuments({
      tenantId: new ObjectId(user.tenantId),
      batchId: new ObjectId(id),
      status: "ACTIVE",
    });
    if (activeCount > 0)
      throw new HttpError(
        409,
        "End or transfer all active candidate enrolments before archiving this batch.",
      );
  }
  if (resource === "programmes") {
    const activeBatches = await db.collection("batches").countDocuments({
      tenantId: new ObjectId(user.tenantId),
      programmeId: new ObjectId(id),
      status: { $in: ["DRAFT", "UPCOMING", "ACTIVE"] },
    });
    if (activeBatches > 0)
      throw new HttpError(
        409,
        "Complete or archive associated batches before archiving this programme.",
      );
  }
  if (resource === "candidates") {
    const journeys = await db
      .collection("candidateJourneys")
      .find(
        {
          tenantId: new ObjectId(user.tenantId),
          candidateId: new ObjectId(id),
          status: { $ne: "ARCHIVED" },
        },
        { projection: { _id: 1 } },
      )
      .toArray();
    const journeyIds = journeys.map((journey) => journey._id);
    const activeEnrollments = await db
      .collection("batchEnrollments")
      .find({
        tenantId: new ObjectId(user.tenantId),
        candidateJourneyId: { $in: journeyIds },
        status: "ACTIVE",
      })
      .toArray();
    await db.collection("batchEnrollments").updateMany(
      {
        tenantId: new ObjectId(user.tenantId),
        candidateJourneyId: { $in: journeyIds },
        status: "ACTIVE",
      },
      {
        $set: {
          status: "ENDED",
          endedAt: new Date(),
          endedBy: new ObjectId(user.id),
        },
      },
    );
    for (const enrollment of activeEnrollments)
      await db.collection("batches").updateOne(
        {
          _id: enrollment.batchId,
          tenantId: new ObjectId(user.tenantId),
          enrolledCount: { $gt: 0 },
        },
        { $inc: { enrolledCount: -1 } },
      );
  }
  const result = await db.collection(collections[resource]).updateOne(
    { _id: new ObjectId(id), ...tenantScope(user) },
    {
      $set: {
        status: "ARCHIVED",
        updatedAt: new Date(),
        updatedBy: new ObjectId(user.id),
      },
    },
  );
  if (!result.matchedCount) throw new HttpError(404, "Record not found.");
  if (resource === "candidates")
    await db.collection("candidateJourneys").updateMany(
      {
        tenantId: new ObjectId(user.tenantId),
        candidateId: new ObjectId(id),
      },
      { $set: { status: "ARCHIVED", updatedAt: new Date() } },
    );
  await audit({
    tenantId: user.tenantId,
    actorId: user.id,
    action: "ARCHIVE",
    entityType: resource,
    entityId: id,
    summary: `Archived ${resource}.`,
  });
  return { success: true };
}
