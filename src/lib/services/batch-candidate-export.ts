import { ObjectId, type Document, type Filter } from "mongodb";
import { getDb } from "@/lib/db/mongodb";
import { HttpError } from "@/lib/security/http";

const MAX_EXPORT_RECORDS = 10_000;

interface BatchDocument extends Document {
  _id: ObjectId;
  name?: string;
  code?: string;
}

interface EnrollmentDocument extends Document {
  candidateJourneyId: ObjectId;
}

interface JourneyDocument extends Document {
  _id: ObjectId;
  candidateId: ObjectId;
  status?: string;
  currentStage?: string;
  journeyCompletionPercentage?: number;
  updatedAt?: Date;
}

interface CandidateDocument extends Document {
  _id: ObjectId;
  fullName?: string;
  primaryEmail?: string;
  primaryPhone?: string;
  desiredIndustry?: string;
  targetRoles?: string[];
  totalExperienceDeclaredYears?: number;
  totalExperienceCalculatedYears?: number;
  currentEmploymentStatus?: string;
  highestQualification?: string;
  status?: string;
  createdAt?: Date;
employmentHistory?: Array<{
  companyName?: string;
  designation?: string;
  startDate?: string;
  endDate?: string;
  pfDoj?: string;
  pfDoe?: string;
}>;
}

export async function getBatchCandidateExportData(
  batchIdValue: string,
  tenantIdValue: string,
  search = "",
) {
  if (!ObjectId.isValid(batchIdValue)) {
    throw new HttpError(400, "Please select a valid batch.");
  }

  if (!ObjectId.isValid(tenantIdValue)) {
    throw new HttpError(401, "Invalid tenant context.");
  }

  const db = await getDb();
  const batchId = new ObjectId(batchIdValue);
  const tenantId = new ObjectId(tenantIdValue);

  // Validate that the selected batch belongs to this tenant.
  const batch = await db.collection<BatchDocument>("batches").findOne({
    _id: batchId,
    tenantId,
    status: { $ne: "ARCHIVED" },
  });

  if (!batch) {
    throw new HttpError(404, "Selected batch was not found.");
  }

  // Retrieve active enrollments for this batch.
  const enrollments = await db
    .collection<EnrollmentDocument>("batchEnrollments")
    .find(
      {
        tenantId,
        batchId,
        status: { $in: ["ACTIVE", "ENDED"] },
      },
      {
        projection: { candidateJourneyId: 1 },
      },
    )
    .toArray();

  const journeyIds = [
    ...new Set(enrollments.map((item) => String(item.candidateJourneyId))),
  ].map((id) => new ObjectId(id));

  if (!journeyIds.length) {
    return {
      batch,
      candidates: [] as CandidateDocument[],
      journeyByCandidate: new Map<string, JourneyDocument>(),
    };
  }

  // Resolve enrolled candidate journeys inside the same tenant.
  const journeys = await db
    .collection<JourneyDocument>("candidateJourneys")
    .find({
      tenantId,
      _id: { $in: journeyIds },
      status: { $ne: "ARCHIVED" },
    })
    .toArray();

  // Prefer active journeys when building the candidate-to-journey map.
  journeys.sort(
    (a, b) =>
      Number(b.status === "ACTIVE") - Number(a.status === "ACTIVE") ||
      new Date(b.updatedAt || 0).getTime() -
        new Date(a.updatedAt || 0).getTime(),
  );

  const journeyByCandidate = new Map<string, JourneyDocument>();

  for (const journey of journeys) {
    const candidateId = String(journey.candidateId);

    if (!journeyByCandidate.has(candidateId)) {
      journeyByCandidate.set(candidateId, journey);
    }
  }

  const candidateIds = [
    ...new Set(journeys.map((journey) => String(journey.candidateId))),
  ].map((id) => new ObjectId(id));

  if (!candidateIds.length) {
    return {
      batch,
      candidates: [] as CandidateDocument[],
      journeyByCandidate,
    };
  }

  // Candidate records must match both the tenant and selected batch.
  const candidateFilter: Filter<CandidateDocument> = {
    tenantId,
    _id: { $in: candidateIds },
    status: { $ne: "ARCHIVED" },
  };

  if (search.trim()) {
    const escaped = search
      .trim()
      .slice(0, 80)
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const regex = new RegExp(escaped, "i");

    candidateFilter.$or = [{ fullName: regex }, { primaryEmail: regex }];
  }

  const candidates = await db
    .collection<CandidateDocument>("candidates")
    .find(candidateFilter)
    .sort({ createdAt: -1 })
    .limit(MAX_EXPORT_RECORDS + 1)
    .toArray();

  if (candidates.length > MAX_EXPORT_RECORDS) {
    throw new HttpError(
      413,
      "This batch exceeds the 10,000-record export limit. Narrow the search and export again.",
    );
  }

  return {
    batch,
    candidates,
    journeyByCandidate,
  };
}
