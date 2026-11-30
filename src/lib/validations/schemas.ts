import { z } from "zod";

const optionalText = (max = 500) =>
  z.string().trim().max(max).optional().or(z.literal(""));

const isValidDateOnly = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const employmentRecordSchema = z
  .object({
    companyName: z.string().trim().max(160),
    designation: z.string().trim().max(160),
    startDate: z.string().max(30),
    endDate: z.string().max(30).optional().or(z.literal("")),
    // PF service details are stored on the employer record, not candidate-wide.
    pfMemberId: optionalText(40),
    pfDoj: z.string().max(30).optional().or(z.literal("")),
    pfDoe: z.string().max(30).optional().or(z.literal("")),
    salaryCtc: z.preprocess(
      (value) => (value === null || value === "" ? undefined : value),
      z.coerce.number().min(0).optional(),
    ),
    reasonForLeaving: optionalText(500),
  })
  .superRefine((record, context) => {
    const hasAnyValue = Boolean(
      record.companyName ||
      record.designation ||
      record.startDate ||
      record.endDate ||
      record.pfDoj ||
      record.pfDoe ||
      record.pfMemberId ||
      record.salaryCtc !== undefined ||
      record.reasonForLeaving,
    );
    if (!hasAnyValue) return;
    if (!record.companyName)
      context.addIssue({
        code: "custom",
        path: ["companyName"],
        message: "Company name is required for an employment record.",
      });
    if (!record.designation)
      context.addIssue({
        code: "custom",
        path: ["designation"],
        message: "Designation is required for an employment record.",
      });
    if (
      !isValidDateOnly(record.startDate)
    ) {
      context.addIssue({
        code: "custom",
        path: ["startDate"],
        message: "Enter a valid employment start date.",
      });
    }
    if (
      record.endDate &&
      !isValidDateOnly(record.endDate)
    ) {
      context.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "Enter a valid employment end date.",
      });
    } else if (
      record.endDate &&
      record.startDate &&
      new Date(record.endDate) < new Date(record.startDate)
    ) {
      context.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "Employment end date cannot be before its start date.",
      });
    }
    // PF dates are intentionally not hard validation blockers. Their format,
    // order and overlaps are persisted as profile warnings for staff review.
  });

export const candidateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  programmeId: z.string().optional().or(z.literal("")),
  primaryEmail: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  primaryPhone: z.string().trim().min(7).max(20),
  currentAddress: optionalText(1000),
  totalExperienceDeclaredYears: z.coerce.number().min(0).max(60).default(0),
  currentEmploymentStatus: z
    .enum(["FRESHER", "EMPLOYED", "NOTICE_PERIOD", "NOT_WORKING"])
    .default("FRESHER"),
  currentCompany: optionalText(160),
  currentDesignation: optionalText(160),
  noticePeriod: optionalText(80),
  lastWorkingDay: optionalText(30),
  highestQualification: z.string().trim().min(1).max(120),
  specialization: optionalText(160),
  institution: optionalText(200),
  yearPassedOut: z.preprocess(
    (value) => (value === null || value === "" ? undefined : value),
    z.coerce.number().int().min(1950).max(2100).optional(),
  ),
  cgpaPercentage: optionalText(30),
  certifications: z.array(z.string().trim().max(160)).max(30).default([]),
  keySkills: z.array(z.string().trim().min(1).max(80)).min(1).max(60),
  desiredIndustry: z.enum(["IT", "NON_IT", "SEMI_IT"]).default("IT"),
  targetRoles: z.array(z.string().trim().min(1).max(120)).min(1).max(20),
  careerPreferences: optionalText(1000),
  currentCtc: z.preprocess(
    (value) => (value === null || value === "" ? undefined : value),
    z.coerce.number().min(0).max(100000000).optional(),
  ),
  expectedCtc: z.preprocess(
    (value) => (value === null || value === "" ? undefined : value),
    z.coerce.number().min(0).max(100000000).optional(),
  ),
  additionalNotes: optionalText(3000),
  secondaryPhone: optionalText(20),
  secondaryEmail: z
    .union([z.string().trim().email().max(254), z.literal("")])
    .optional(),
  emergencyContactName: optionalText(120),
  emergencyContactRelationship: optionalText(80),
  education: z
    .array(
      z.object({
        qualification: optionalText(120),
        specialization: optionalText(160),
        institution: optionalText(200),
        year: z.preprocess(
          (value) => (value === null || value === "" ? undefined : value),
          z.coerce.number().int().min(1950).max(2100).optional(),
        ),
        score: optionalText(30),
      }),
    )
    .max(15)
    .default([]),
  employmentHistory: z.array(employmentRecordSchema).max(30).default([]),
  pfDisclosure: z
    .enum(["YES", "NO", "NOT_SURE", "PREFER_NOT_TO_DISCLOSE"])
    .default("NO"),
  pfUan: optionalText(20),
});

export const programmeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(30).toUpperCase(),
  description: optionalText(1500),
  durationWeeks: z.coerce.number().int().min(1).max(156).default(12),
  status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
});

export const batchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(30).toUpperCase(),
  programmeId: z.string().min(1),
  startDate: z.string().min(10).max(30),
  endDate: z.string().min(10).max(30),
  capacity: z.coerce.number().int().min(1).max(1000),
  mode: z.enum(["ONLINE", "OFFLINE", "HYBRID"]).default("ONLINE"),
  location: optionalText(240),
  schedule: optionalText(240),
  status: z
    .enum(["DRAFT", "UPCOMING", "ACTIVE", "COMPLETED", "ARCHIVED"])
    .default("UPCOMING"),
  responsibleTrainerId: z.string().optional().or(z.literal("")),
});

export const resourceSchemas = {
  candidates: candidateSchema,
  programmes: programmeSchema,
  batches: batchSchema,
  trainingSessions: z
    .object({
      batchId: z.string(),
      title: z.string().trim().min(2).max(160),
      topic: optionalText(300),
      sessionDate: z.string().min(10).max(30),
      startTime: optionalText(20),
      endTime: optionalText(20),
      mode: z.enum(["ONLINE", "OFFLINE", "HYBRID"]).default("ONLINE"),
      meetingReference: optionalText(500),
      status: z.enum(["PLANNED", "COMPLETED", "CANCELLED"]).default("PLANNED"),
    })
    .superRefine((value, context) => {
      if (value.startTime && value.endTime && value.endTime <= value.startTime)
        context.addIssue({
          code: "custom",
          path: ["endTime"],
          message: "End time must be later than start time.",
        });
    }),
  assessments: z.object({
    batchId: z.string(),
    title: z.string().trim().min(2).max(160),
    category: z.enum([
      "TECHNICAL",
      "PRACTICAL",
      "APTITUDE",
      "COMMUNICATION",
      "PROJECT",
      "MOCK_INTERVIEW",
    ]),
    assessmentDate: z.string().min(10).max(30),
    maxScore: z.coerce.number().positive().max(10000),
    description: optionalText(1000),
  }),
  companies: z.object({
    name: z.string().trim().min(2).max(160),
    relationshipType: z.enum(["EMPLOYER", "RECRUITMENT_PARTNER", "BOTH"]).default("EMPLOYER"),
    website: optionalText(300),
    location: optionalText(200),
    notes: optionalText(1000),
  }),
  companyContacts: z.object({
    companyId: z.string().regex(/^[a-f\d]{24}$/i),
    name: z.string().trim().min(2).max(120),
    designation: optionalText(120),
    email: z.union([z.string().trim().email().max(254), z.literal("")]).optional(),
    phone: optionalText(24),
    contactType: z.enum(["HR", "HIRING_MANAGER", "RECRUITMENT_PARTNER", "OTHER"]).default("HR"),
    status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
    notes: optionalText(1000),
  }),
  jobOpenings: z
    .object({
      companyId: z.string(),
      title: z.string().trim().min(2).max(160),
      location: optionalText(200),
      employmentType: z
        .enum(["FULL_TIME", "CONTRACT", "INTERNSHIP"])
        .default("FULL_TIME"),
      minCtc: z.preprocess(
        (value) => (value === null || value === "" ? undefined : value),
        z.coerce.number().min(0).optional(),
      ),
      maxCtc: z.preprocess(
        (value) => (value === null || value === "" ? undefined : value),
        z.coerce.number().min(0).optional(),
      ),
      requiredExperienceMin: z.preprocess(
        (value) => (value === null || value === "" ? undefined : value),
        z.coerce.number().min(0).max(60).optional(),
      ),
      requiredExperienceMax: z.preprocess(
        (value) => (value === null || value === "" ? undefined : value),
        z.coerce.number().min(0).max(60).optional(),
      ),
      vacancies: z.preprocess(
        (value) => (value === null || value === "" ? 1 : value),
        z.coerce.number().int().min(1).max(10000).default(1),
      ),
      status: z.enum(["OPEN", "ON_HOLD", "CLOSED"]).default("OPEN"),
      description: optionalText(2000),
    })
    .superRefine((value, context) => {
      if (
        value.minCtc !== undefined &&
        value.maxCtc !== undefined &&
        value.maxCtc < value.minCtc
      )
        context.addIssue({
          code: "custom",
          path: ["maxCtc"],
          message: "Maximum CTC must be greater than or equal to minimum CTC.",
        });
      if (
        value.requiredExperienceMin !== undefined &&
        value.requiredExperienceMax !== undefined &&
        value.requiredExperienceMax < value.requiredExperienceMin
      )
        context.addIssue({
          code: "custom",
          path: ["requiredExperienceMax"],
          message: "Maximum required experience must be greater than or equal to minimum experience.",
        });
    }),
  applications: z.object({
    candidateJourneyId: z.string().regex(/^[a-f\d]{24}$/i),
    jobOpeningId: z.string().regex(/^[a-f\d]{24}$/i),
    appliedDate: z.string().min(10).max(30),
    status: z.enum([
      "APPLIED",
      "RESUME_SENT",
      "SCREENING",
      "SHORTLISTED",
      "INTERVIEW_SCHEDULED",
      "INTERVIEW_IN_PROGRESS",
      "INTERVIEW",
      "ON_HOLD",
      "OFFER_RECEIVED",
      "OFFER_ACCEPTED",
      "OFFERED",
      "PLACED",
      "PLACEMENT_DROPPED",
      "REJECTED",
      "WITHDRAWN",
      "CLOSED",
    ]).default("APPLIED"),
    offeredCtc: z.preprocess(
      (value) => (value === null || value === "" ? undefined : value),
      z.coerce.number().min(0).max(100000000).optional(),
    ),
    joiningDate: optionalText(30),
    offerNotes: optionalText(1500),
    rejectionReason: z.enum([
      "SKILLS_MISMATCH",
      "EXPERIENCE_MISMATCH",
      "COMMUNICATION",
      "SALARY_MISMATCH",
      "ROLE_FILLED",
      "OTHER",
    ]).optional().or(z.literal("")),
    rejectionFeedback: optionalText(2000),
    withdrawalReason: optionalText(1000),
    holdReason: optionalText(1000),
    notes: optionalText(1500),
  }),
  interviews: z
    .object({
      applicationId: z.string(),
      candidateJourneyId: z.string().optional(),
      companyName: optionalText(160),
      clientOrganization: optionalText(160),
      roundName: z.string().trim().min(2).max(120),
      scheduledAt: z.string().min(10).max(40),
      mode: z.enum(["ONLINE", "OFFLINE", "PHONE"]).default("ONLINE"),
      status: z
        .enum(["SCHEDULED", "CLEARED", "REJECTED", "ON_HOLD", "CANCELLED"])
        .default("SCHEDULED"),
      holdReason: optionalText(1000),
      nextFollowUpAt: optionalText(40),
      interviewerId: z
        .string()
        .regex(/^[a-f\d]{24}$/i)
        .optional()
        .or(z.literal("")),
      feedback: optionalText(1500),
      outcomeNotes: optionalText(1500),
      scorecard: z
        .array(
          z.object({
            competency: z.string().trim().min(1).max(120),
            score: z.coerce.number().min(0).max(100),
            maxScore: z.coerce.number().positive().max(100),
            comments: optionalText(500),
          }),
        )
        .max(30)
        .default([]),
    })
    .superRefine((value, context) => {
      value.scorecard.forEach((item, index) => {
        if (item.score > item.maxScore)
          context.addIssue({
            code: "custom",
            path: ["scorecard", index, "score"],
            message: "Score cannot exceed the maximum score.",
          });
      });
      if (value.status === "ON_HOLD") {
        if (!value.holdReason)
          context.addIssue({ code: "custom", path: ["holdReason"], message: "A reason is required when an interview is on hold." });
        if (!value.nextFollowUpAt)
          context.addIssue({ code: "custom", path: ["nextFollowUpAt"], message: "Set a follow-up date when an interview is on hold." });
      }
    }),
  placements: z.object({
    candidateJourneyId: z.string().optional().or(z.literal("")),
    applicationId: z.string().regex(/^[a-f\d]{24}$/i).optional().or(z.literal("")),
    companyName: z.string().trim().min(2).max(160),
    designation: z.string().trim().min(2).max(160),
    joiningDate: z.string().min(10).max(30),
    ctc: z.coerce.number().min(0),
    status: z
      .enum(["OFFER_ACCEPTED", "JOINED", "DROPPED"])
      .default("OFFER_ACCEPTED"),
    joinedAt: optionalText(40),
    dropReason: optionalText(1000),
  }),
} as const;

export type ResourceName = keyof typeof resourceSchemas;
export const resourceNames = Object.keys(resourceSchemas) as ResourceName[];
