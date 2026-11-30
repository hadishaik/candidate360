import { ObjectId } from "mongodb";
import { Candidate, CandidateJourney } from "@/lib/db/models";
import { getDb } from "@/lib/db/mongodb";
import { encryptSensitive } from "@/lib/security/crypto";
import { calculateExperienceYears } from "@/lib/utils/experience";
import { getPfHistoryWarnings } from "@/lib/utils/pf-history";
import { calculateJourneyCompletion, initialMilestones } from "@/lib/utils/journey";
import { candidateActivity } from "@/lib/services/audit";
import { HttpError } from "@/lib/security/http";
import type { CurrentUser } from "@/lib/authz";
import type { z } from "zod";
import { candidateSchema } from "@/lib/validations/schemas";

export type CandidateInput = z.infer<typeof candidateSchema>;

export async function createCandidate(input: CandidateInput, actor: CurrentUser) {
  const db = await getDb();
  const now = new Date();
  const tenantId = new ObjectId(actor.tenantId);
  const duplicate = await db.collection("candidates").findOne({ tenantId, primaryEmail: input.primaryEmail });
  if (duplicate) throw new HttpError(409, "A candidate with this primary email already exists.");
  const pfUan = input.pfUan?.trim();
  const tenantConfig = await db.collection("tenants").findOne({ _id: tenantId }, { projection: { "configuration.candidateStages": 1 } });
  const configuredStages = tenantConfig?.configuration?.candidateStages as { key?: string }[] | undefined;
  const initialStage = configuredStages?.slice().sort((a, b) => Number((a as { order?: number }).order || 0) - Number((b as { order?: number }).order || 0))[0]?.key || "REGISTRATION_ASSESSMENT";
  const milestones = initialMilestones();
  const employmentHistory = input.employmentHistory.map((item) => {
    const { pfMemberId, ...record } = item;
    const memberId = pfMemberId?.trim();
    return {
      ...record,
      ...(memberId
        ? {
            pfMemberIdEncrypted: encryptSensitive(memberId),
            pfMemberIdMasked: `••••${memberId.slice(-4)}`,
          }
        : {}),
    };
  });
  const candidate = {
    tenantId,
    fullName: input.fullName,
    primaryEmail: input.primaryEmail,
    primaryPhone: input.primaryPhone,
    currentAddress: input.currentAddress || "",
    totalExperienceDeclaredYears: input.totalExperienceDeclaredYears,
    totalExperienceCalculatedYears: calculateExperienceYears(employmentHistory),
    currentEmploymentStatus: input.currentEmploymentStatus,
    currentCompany: input.currentCompany || "",
    currentDesignation: input.currentDesignation || "",
    noticePeriod: input.noticePeriod || "",
    lastWorkingDay: input.lastWorkingDay || "",
    highestQualification: input.highestQualification || "",
    specialization: input.specialization || "",
    institution: input.institution || "",
    yearPassedOut: input.yearPassedOut,
    cgpaPercentage: input.cgpaPercentage || "",
    certifications: input.certifications,
    keySkills: input.keySkills,
    desiredIndustry: input.desiredIndustry,
    targetRoles: input.targetRoles,
    careerPreferences: input.careerPreferences || "",
    currentCtc: input.currentCtc,
    expectedCtc: input.expectedCtc,
    additionalNotes: input.additionalNotes || "",
    secondaryPhone: input.secondaryPhone || "",
    secondaryEmail: input.secondaryEmail || "",
    emergencyContactName: input.emergencyContactName || "",
    emergencyContactRelationship: input.emergencyContactRelationship || "",
    education: input.education,
    employmentHistory,
    // Preserve PF anomalies as visible data-quality warnings; do not reject a valid candidate profile.
    pfHistoryWarnings: getPfHistoryWarnings(input.employmentHistory),
    pf: {
      disclosure: input.pfDisclosure,
      uanEncrypted: pfUan ? encryptSensitive(pfUan) : undefined,
      uanMasked: pfUan ? `••••${pfUan.slice(-4)}` : undefined,
      verificationStatus: "NOT_VERIFIED",
    },
    status: "ACTIVE",
    createdAt: now,
    updatedAt: now,
    createdBy: new ObjectId(actor.id),
    updatedBy: new ObjectId(actor.id),
  };
  let candidateId: ObjectId;
  try {
    const createdCandidate = await Candidate.create(candidate);
    candidateId = new ObjectId(String(createdCandidate._id));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as { code: number }).code === 11000) throw new HttpError(409, "A candidate with this primary email already exists.");
    throw error;
  }
  const programmeValue = (input as unknown as { programmeId?: string | ObjectId }).programmeId;
  const programmeId = programmeValue instanceof ObjectId ? programmeValue : (programmeValue && ObjectId.isValid(programmeValue) ? new ObjectId(programmeValue) : null);
  const journey = {
    tenantId,
    candidateId,
    status: "ACTIVE",
    currentStage: initialStage,
    programmeId,
    milestones,
    journeyCompletionPercentage: calculateJourneyCompletion(milestones),
    performanceScore: null,
    jobReadinessScore: null,
    createdAt: now,
    updatedAt: now,
  };
  try {
    const createdJourney = await CandidateJourney.create(journey);
    await candidateActivity(candidateId.toString(), actor.id, "CANDIDATE_REGISTERED", "Candidate profile registered and initial journey created.", actor.tenantId);
    return { candidateId: candidateId.toString(), journeyId: String(createdJourney._id) };
  } catch (error) {
    await db.collection("candidateJourneys").deleteMany({ candidateId });
    await db.collection("candidates").deleteOne({ _id: candidateId });
    throw error;
  }
}

export function candidateDto(doc: Record<string, unknown>, role: "SUPER_ADMIN" | "TENANT_ADMIN" | "ADMIN" | "RECRUITER" | "TRAINER" | "INTERVIEWER" | "CANDIDATE") {
  const output: Record<string, unknown> = {
    _id: String(doc._id),
    fullName: doc.fullName,
    primaryEmail: doc.primaryEmail,
    primaryPhone: doc.primaryPhone,
    secondaryPhone: doc.secondaryPhone,
    secondaryEmail: doc.secondaryEmail,
    emergencyContactName: doc.emergencyContactName,
    emergencyContactRelationship: doc.emergencyContactRelationship,
    currentAddress: doc.currentAddress,
    totalExperienceDeclaredYears: doc.totalExperienceDeclaredYears,
    totalExperienceCalculatedYears: doc.totalExperienceCalculatedYears,
    currentEmploymentStatus: doc.currentEmploymentStatus,
    currentCompany: doc.currentCompany,
    currentDesignation: doc.currentDesignation,
    highestQualification: doc.highestQualification,
    specialization: doc.specialization,
    institution: doc.institution,
    yearPassedOut: doc.yearPassedOut,
    certifications: doc.certifications,
    keySkills: doc.keySkills,
    desiredIndustry: doc.desiredIndustry,
    targetRoles: doc.targetRoles,
    education: doc.education,
    // Salary history and compensation data stay restricted to tenant Admins.
    employmentHistory: Array.isArray(doc.employmentHistory)
      ? (doc.employmentHistory as Record<string, unknown>[]).map((record) => {
          const safe = { ...record };
          delete safe.salaryCtc;
          delete safe.pfDoj;
          delete safe.pfDoe;
          delete safe.pfMemberId;
          delete safe.pfMemberIdEncrypted;
          delete safe.pfMemberIdMasked;
          return role === "ADMIN" || role === "RECRUITER"
            ? { ...safe, ...(role === "ADMIN" ? { salaryCtc: record.salaryCtc, pfDoj: record.pfDoj, pfDoe: record.pfDoe, pfMemberIdMasked: record.pfMemberIdMasked } : { pfDoj: record.pfDoj, pfDoe: record.pfDoe }) }
            : safe;
        })
      : [],
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
  if (role === "ADMIN" || role === "RECRUITER") {
    const savedWarnings = Array.isArray(doc.pfHistoryWarnings)
      ? doc.pfHistoryWarnings as string[]
      : [];
    output.pfHistoryWarnings = savedWarnings.length
      ? savedWarnings
      : getPfHistoryWarnings(Array.isArray(doc.employmentHistory) ? doc.employmentHistory as Record<string, unknown>[] : []);
  }
  if (role === "ADMIN") {
    output.currentCtc = doc.currentCtc;
    output.expectedCtc = doc.expectedCtc;
    output.additionalNotes = doc.additionalNotes;
    output.pfDisclosure = (doc.pf as { disclosure?: string } | undefined)?.disclosure;
    output.pfUanMasked = (doc.pf as { uanMasked?: string } | undefined)?.uanMasked;
  }
  return output;
}
