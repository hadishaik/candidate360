import mongoose, { Schema } from "mongoose";


const { ObjectId } = Schema.Types;
const timestamps = {
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
};
const tenantOwned = {
  tenantId: { type: ObjectId, ref: "Tenant", required: true, index: true },
  ...timestamps,
};

const tenantSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, lowercase: true, unique: true },
    status: {
      type: String,
      enum: ["ACTIVE", "SUSPENDED", "TRIAL"],
      default: "TRIAL",
      index: true,
    },
    branding: {
      logoUrl: String,
      primaryColor: { type: String, default: "#0092b8" },
      secondaryColor: { type: String, default: "#007595" },
      footer: String,
    },
    domain: { type: String, lowercase: true, sparse: true, unique: true },
    subdomain: { type: String, lowercase: true, sparse: true, unique: true },
    timezone: { type: String, default: "Asia/Kolkata" },
    currency: { type: String, default: "INR" },
    configuration: {
      candidateStages: [Schema.Types.Mixed],
      documentRequirements: [Schema.Types.Mixed],
      dropdownOptions: [Schema.Types.Mixed],
    },
    subscription: {
      plan: {
        type: String,
        enum: ["FREE", "STARTER", "GROWTH", "ENTERPRISE"],
        default: "FREE",
      },
      status: { type: String, default: "TRIAL" },
      seatsLimit: { type: Number, default: 5 },
      candidatesLimit: { type: Number, default: 100 },
      storageLimitBytes: { type: Number, default: 1073741824 },
      renewsAt: Date,
    },
  },
  { timestamps: true, collection: "tenants" },
);
tenantSchema.index({ status: 1, createdAt: -1 });

const userSchema = new Schema(
  {
    ...tenantOwned,
    tenantId: { type: ObjectId, ref: "Tenant", required: false, index: true },
    name: { type: String, required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: String,
    role: {
      type: String,
      enum: [
        "SUPER_ADMIN",
        "TENANT_ADMIN",
        "ADMIN",
        "RECRUITER",
        "TRAINER",
        "INTERVIEWER",
        "CANDIDATE",
      ],
      required: true,
    },
    status: { type: String, default: "ACTIVE" },
    sessionVersion: { type: Number, default: 0 },
    mustChangePassword: Boolean,
  },
  { strict: false, collection: "users" },
);
userSchema.index(
  { tenantId: 1, email: 1 },
  { unique: true, partialFilterExpression: { tenantId: { $exists: true } } },
);
userSchema.index({ tenantId: 1, role: 1, status: 1 });

function tenantModel(
  name: string,
  collection: string,
  extra: Record<string, unknown> = {},
  indexes: Array<
    [Record<string, 1 | -1>, Record<string, unknown>?]
  > = [],
) {
  const schema = new Schema(
    { ...tenantOwned, ...extra },
    {
      strict: false,
      timestamps: true,
      collection,
    },
  );

  schema.index({ tenantId: 1, createdAt: -1 });
  schema.index({ tenantId: 1, updatedAt: -1 });

  for (const [keys, options] of indexes) {
    schema.index(keys, options as never);
  }

  return (
    mongoose.models[name] ??
    mongoose.model(name, schema)
  );
}

export const Tenant =
  mongoose.models.Tenant ??
  mongoose.model("Tenant", tenantSchema);

export const User =
  mongoose.models.User ??
  mongoose.model("User", userSchema);
  
export const Candidate = tenantModel(
  "Candidate",
  "candidates",
  {
    fullName: String,
    primaryEmail: String,
    primaryPhone: String,
    secondaryPhone: String,
    secondaryEmail: String,
    emergencyContactName: String,
    emergencyContactRelationship: String,
  },
  [[{ tenantId: 1, primaryEmail: 1 }, { unique: true }]],
);
export const CandidateJourney = tenantModel(
  "CandidateJourney",
  "candidateJourneys",
  { candidateId: ObjectId, currentStage: String, status: String },
  [
    [{ tenantId: 1, candidateId: 1, status: 1 }],
    [
      { tenantId: 1, candidateId: 1 },
      { unique: true, partialFilterExpression: { status: "ACTIVE" } },
    ],
  ],
);
export const Programme = tenantModel(
  "Programme",
  "programmes",
  { name: String, code: String },
  [[{ tenantId: 1, code: 1 }, { unique: true }]],
);
export const Batch = tenantModel(
  "Batch",
  "batches",
  { name: String, code: String, programmeId: ObjectId, responsibleTrainerId: Schema.Types.Mixed },
  [
    [{ tenantId: 1, code: 1 }, { unique: true }],
    [{ tenantId: 1, responsibleTrainerId: 1, status: 1 }],
  ],
);
export const Interview = tenantModel(
  "Interview",
  "interviews",
  {
    applicationId: ObjectId,
    candidateJourneyId: ObjectId,
    companyName: String,
    clientOrganization: String,
    roundName: String,
    scheduledAt: Date,
    status: {
      type: String,
      enum: ["SCHEDULED", "CLEARED", "REJECTED", "ON_HOLD", "CANCELLED"],
      default: "SCHEDULED",
    },
    holdReason: String,
    nextFollowUpAt: Date,
    interviewerId: ObjectId,
    scorecard: [
      { competency: String, score: Number, maxScore: Number, comments: String },
    ],
    feedback: String,
    outcomeNotes: String,
  },
  [
    [{ tenantId: 1, scheduledAt: -1 }],
    [{ tenantId: 1, applicationId: 1, scheduledAt: -1 }],
  ],
);
export const ShareLink = tenantModel(
  "CandidateShareLink",
  "candidateShareLinks",
  {
    candidateJourneyId: ObjectId,
    tokenHash: { type: String, required: true },
    expiresAt: Date,
    passwordHash: String,
    revokedAt: Date,
    includeBatch: Boolean,
  },
  [[{ tokenHash: 1 }, { unique: true }]],
);
// tenantModel already adds the tenantId + createdAt index. Do not declare it again here.
export const AuditLog = tenantModel("AuditLog", "auditLogs", {
  actorId: ObjectId,
  action: String,
  entityType: String,
  entityId: Schema.Types.Mixed,
  summary: String,
  metadata: Schema.Types.Mixed,
  ipAddress: String,
  userAgent: String,
});
export const SubscriptionUsage = tenantModel(
  "SubscriptionUsage",
  "subscriptionUsage",
  {
    period: String,
    activeCandidates: Number,
    userSeats: Number,
    storageBytes: Number,
  },
  [[{ tenantId: 1, period: 1 }, { unique: true }]],
);
export const TenantConfig = tenantModel(
  "TenantConfig",
  "appConfigOptions",
  {
    category: String,
    key: String,
    label: String,
    value: String,
    status: String,
  },
  [[{ tenantId: 1, category: 1, key: 1 }, { unique: true }]],
);
export const DocumentRecord = tenantModel(
  "CandidateDocument",
  "candidateDocuments",
  {
    candidateId: ObjectId,
    documentType: String,
    fileUrl: String,
    sizeBytes: Number,
    status: String,
    uploadedAt: Date,
  },
  [[{ tenantId: 1, candidateId: 1, documentType: 1 }]],
);
export const BatchEnrollment = tenantModel(
  "BatchEnrollment",
  "batchEnrollments",
  { batchId: ObjectId, candidateJourneyId: ObjectId, status: String },
  [
    [{ tenantId: 1, batchId: 1, status: 1 }],
    [
      { tenantId: 1, candidateJourneyId: 1 },
      { unique: true, partialFilterExpression: { status: "ACTIVE" } },
    ],
  ],
);
export const BatchTrainerAssignment = tenantModel(
  "BatchTrainerAssignment",
  "batchTrainerAssignments",
  { batchId: ObjectId, trainerId: ObjectId, status: String },
  [
    [{ tenantId: 1, batchId: 1, status: 1 }],
    [{ tenantId: 1, trainerId: 1, status: 1 }],
    [
      { tenantId: 1, batchId: 1 },
      { unique: true, partialFilterExpression: { status: "ACTIVE" } },
    ],
  ],
);
export const CandidateAccessGrant = tenantModel(
  "CandidateAccessGrant",
  "candidateAccessGrants",
  {
    candidateId: { type: ObjectId, required: true },
    userId: { type: ObjectId, required: true },
    status: { type: String, enum: ["ACTIVE", "REVOKED", "EXPIRED"], default: "ACTIVE" },
    reason: { type: String, trim: true, maxlength: 500 },
    grantedBy: ObjectId,
    grantedAt: { type: Date, default: Date.now },
    expiresAt: Date,
    revokedBy: ObjectId,
    revokedAt: Date,
  },
  [
    [{ tenantId: 1, userId: 1, status: 1 }],
    [{ tenantId: 1, candidateId: 1, status: 1 }],
    [
      { tenantId: 1, candidateId: 1, userId: 1 },
      { unique: true, partialFilterExpression: { status: "ACTIVE" } },
    ],
  ],
);
export const TrainingSession = tenantModel(
  "TrainingSession",
  "trainingSessions",
  { batchId: ObjectId, title: String, sessionDate: Date, status: String },
  [[{ tenantId: 1, batchId: 1, sessionDate: 1 }]],
);
export const Attendance = tenantModel(
  "Attendance",
  "attendance",
  {
    sessionId: {
      type: ObjectId,
      required: true,
    },
    batchId: ObjectId,
    candidateJourneyId: {
      type: ObjectId,
      required: true,
    },
    status: {
      type: String,
      enum: ["PRESENT", "ABSENT", "LATE", "EXCUSED"],
      required: true,
    },
    remarks: {
      type: String,
      maxlength: 300,
      default: "",
    },
    createdBy: ObjectId,
    updatedBy: ObjectId,
  },
  [
    [
      {
        tenantId: 1,
        sessionId: 1,
        candidateJourneyId: 1,
      },
      { unique: true },
    ],
  ],
);
export const Assessment = tenantModel(
  "Assessment",
  "assessments",
  { batchId: ObjectId, title: String, category: String },
  [[{ tenantId: 1, batchId: 1 }]],
);
export const AssessmentResult = tenantModel(
  "AssessmentResult",
  "assessmentResults",
  { assessmentId: ObjectId, candidateJourneyId: ObjectId, score: Number },
  [[{ tenantId: 1, assessmentId: 1, candidateJourneyId: 1 }, { unique: true }]],
);
export const Company = tenantModel(
  "Company",
  "companies",
  { name: String, relationshipType: String },
  [[{ tenantId: 1, name: 1 }]],
);
export const CompanyContact = tenantModel(
  "CompanyContact",
  "companyContacts",
  { companyId: ObjectId, companyName: String, name: String, email: String, phone: String, contactType: String, status: String },
  [
    [{ tenantId: 1, companyId: 1, status: 1 }],
    [{ tenantId: 1, email: 1 }],
  ],
);
export const JobOpening = tenantModel(
  "JobOpening",
  "jobOpenings",
  { companyId: ObjectId, companyName: String, title: String, vacancies: Number, status: String },
  [[{ tenantId: 1, status: 1 }]],
);
export const Application = tenantModel(
  "Application",
  "applications",
  {
    candidateJourneyId: ObjectId,
    candidateId: ObjectId,
    programmeId: ObjectId,
    batchId: ObjectId,
    jobOpeningId: ObjectId,
    companyName: String,
    roleTitle: String,
    requiredExperienceMin: Number,
    requiredExperienceMax: Number,
    candidateExperienceYears: Number,
    appliedDate: String,
    status: {
      type: String,
      enum: [
        "APPLIED", "RESUME_SENT", "SCREENING", "SHORTLISTED",
        "INTERVIEW_SCHEDULED", "INTERVIEW_IN_PROGRESS", "INTERVIEW",
        "ON_HOLD", "OFFER_RECEIVED", "OFFERED", "OFFER_ACCEPTED",
        "REJECTED", "WITHDRAWN", "CLOSED", "PLACED", "PLACEMENT_DROPPED",
      ],
      default: "APPLIED",
    },
    notes: String,
    nextFollowUpAt: Date,
    followUpOwnerId: ObjectId,
    followUpNotes: String,
    offeredCtc: Number,
    joiningDate: Date,
    offerReceivedAt: Date,
    offerAcceptedAt: Date,
    placementId: ObjectId,
    offerNotes: String,
    rejectionReason: String,
    rejectionFeedback: String,
    withdrawalReason: String,
    holdReason: String,
    recruiterId: ObjectId,
  },
  [
    [{ tenantId: 1, candidateJourneyId: 1, status: 1 }],
    [{ tenantId: 1, status: 1, updatedAt: -1 }],
    [{ tenantId: 1, nextFollowUpAt: 1, status: 1 }],
    [{ tenantId: 1, followUpOwnerId: 1, nextFollowUpAt: 1 }],
    [{ tenantId: 1, programmeId: 1, status: 1 }],
    [{ tenantId: 1, batchId: 1, status: 1 }],
  ],
);
export const ApplicationActivity = tenantModel(
  "ApplicationActivity",
  "applicationActivities",
  {
    applicationId: { type: ObjectId, required: true },
    actorId: { type: ObjectId, required: true },
    action: { type: String, required: true },
    fromStatus: String,
    toStatus: String,
    details: { type: String, maxlength: 2000 },
    changes: Schema.Types.Mixed,
  },
  [[{ tenantId: 1, applicationId: 1, createdAt: -1 }]],
);
export const RecruitmentFollowUp = tenantModel(
  "RecruitmentFollowUp",
  "recruitmentFollowUps",
  {
    applicationId: { type: ObjectId, required: true },
    legacyApplicationId: ObjectId,
    batchId: ObjectId,
    batchName: String,
    batchCode: String,
    responsibleTrainerId: ObjectId,
    candidateJourneyId: { type: ObjectId, required: true },
    candidateId: { type: ObjectId, required: true },
    jobOpeningId: { type: ObjectId, required: true },
    companyName: { type: String, required: true },
    roleTitle: { type: String, required: true },
    applicationStatusSnapshot: { type: String, required: true },
    scheduledAt: { type: Date, required: true },
    completedAt: Date,
    status: {
      type: String,
      enum: ["SCHEDULED", "COMPLETED", "CANCELLED"],
      default: "SCHEDULED",
      required: true,
    },
    channel: {
      type: String,
      enum: ["CALL", "EMAIL", "WHATSAPP", "MEETING", "PORTAL", "OTHER"],
    },
    contactPerson: String,
    outcome: {
      type: String,
      enum: [
        "NO_RESPONSE", "IN_PROGRESS", "RESUME_REQUESTED", "SHORTLISTED",
        "INTERVIEW_UPDATE", "ON_HOLD", "OFFER_UPDATE", "REJECTED", "OTHER",
      ],
    },
    notes: { type: String, maxlength: 3000 },
    progressUpdate: { type: String, maxlength: 2000 },
    ownerId: ObjectId,
    completedBy: ObjectId,
    cancelledAt: Date,
    cancelledBy: ObjectId,
    cancelReason: { type: String, maxlength: 1000 },
  },
  [
    [{ tenantId: 1, status: 1, scheduledAt: 1 }],
    [{ tenantId: 1, legacyApplicationId: 1 }, { unique: true, partialFilterExpression: { legacyApplicationId: { $exists: true } } }],
    [{ tenantId: 1, applicationId: 1, scheduledAt: -1 }],
    [{ tenantId: 1, ownerId: 1, status: 1, scheduledAt: 1 }],
    [{ tenantId: 1, batchId: 1, status: 1, scheduledAt: 1 }],
    [{ tenantId: 1, candidateJourneyId: 1, status: 1, scheduledAt: 1 }],
  ],
);
export const Placement = tenantModel(
  "Placement",
  "placements",
  {
    applicationId: ObjectId,
    candidateJourneyId: ObjectId,
    candidateId: ObjectId,
    companyName: String,
    designation: String,
    ctc: Number,
    joiningDate: Date,
    status: { type: String, enum: ["OFFER_ACCEPTED", "JOINED", "DROPPED"], default: "OFFER_ACCEPTED" },
    joinedAt: Date,
    dropReason: String,
  },
  [
    [{ tenantId: 1, status: 1 }],
    [{ tenantId: 1, applicationId: 1 }, { unique: true, partialFilterExpression: { applicationId: { $exists: true } } }],
  ],
);
export const CandidateActivity = tenantModel(
  "CandidateActivity",
  "candidateActivities",
  {
    candidateId: ObjectId,
    actorId: ObjectId,
    action: String,
    description: String,
  },
  [[{ tenantId: 1, candidateId: 1, createdAt: -1 }]],
);
export const ShareAccessLog = tenantModel(
  "ShareAccessLog",
  "candidateShareAccessLogs",
  { shareLinkId: ObjectId, accessedAt: Date },
  [[{ tenantId: 1, shareLinkId: 1, accessedAt: -1 }]],
);

// Google Drive integration — one connected account per tenant.
export const GoogleDriveIntegration = tenantModel(
  "GoogleDriveIntegration",
  "googleDriveIntegrations",
  {
    provider: {
      type: String,
      enum: ["GOOGLE_DRIVE"],
      default: "GOOGLE_DRIVE",
      required: true,
    },

    googleEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },

    googleSubject: {
      type: String,
      required: true,
    },

    refreshTokenEncrypted: {
      type: String,
      required: true,
      select: false,
    },

    scopes: {
      type: [String],
      default: [],
    },

    status: {
      type: String,
      enum: ["CONNECTED", "REAUTH_REQUIRED"],
      default: "CONNECTED",
    },

    connectedBy: ObjectId,
    connectedAt: Date,
    lastError: String,
  },
  [[{ tenantId: 1, provider: 1 }, { unique: true }]],
);

export const TrainingRecordingDistribution = tenantModel(
  "TrainingRecordingDistribution",
  "trainingRecordingDistributions",
  {
    sessionId: { type: ObjectId, required: true },
    batchId: { type: ObjectId, required: true },

    fileId: { type: String, required: true },
    fileName: { type: String, required: true },
    mimeType: String,
    webViewLink: String,

    candidateId: { type: ObjectId, required: true },
    candidateJourneyId: { type: ObjectId, required: true },
    candidateEmail: {
      type: String,
      required: true,
      lowercase: true,
    },

    status: {
      type: String,
      enum: ["PENDING", "SHARED", "FAILED"],
      default: "PENDING",
    },

    permissionId: String,
    attempts: { type: Number, default: 0 },
    sharedAt: Date,
    lastError: String,
    sharedBy: ObjectId,
  },
  [
    [
      { tenantId: 1, sessionId: 1, candidateId: 1 },
      { unique: true },
    ],
    [{ tenantId: 1, batchId: 1, status: 1 }],
  ],
);
