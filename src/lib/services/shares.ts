import bcrypt from "bcryptjs";
import { ObjectId } from "mongodb";
import { ShareLink } from "@/lib/db/models";
import { getDb } from "@/lib/db/mongodb";
import { createShareToken, hashToken } from "@/lib/security/crypto";
import { HttpError } from "@/lib/security/http";
import { audit } from "@/lib/services/audit";
import type { CurrentUser } from "@/lib/authz";

function toShareDate(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  if (typeof value === "string" && value.trim()) {
    const date = new Date(value);

    return Number.isNaN(date.getTime()) ? value : date.toISOString();
  }

  return null;
}

export async function createCandidateShareLink(
  input: {
    candidateJourneyId: string;
    expiryDays?: number | null;
    includeBatch?: boolean;
    password?: string;
  },
  actor: CurrentUser,
) {
  if (!ObjectId.isValid(input.candidateJourneyId))
    throw new HttpError(400, "Invalid candidate journey ID.");
  const db = await getDb();
  const journey = await db.collection("candidateJourneys").findOne({
    _id: new ObjectId(input.candidateJourneyId),
    tenantId: new ObjectId(actor.tenantId),
    status: { $ne: "ARCHIVED" },
  });
  if (!journey) throw new HttpError(404, "Candidate journey not found.");
  const candidate = await db.collection("candidates").findOne(
    {
      _id: journey.candidateId,
      tenantId: new ObjectId(actor.tenantId),
      status: "ACTIVE",
    },
    { projection: { _id: 1 } },
  );
  if (!candidate) throw new HttpError(404, "Candidate not found.");
  const token = createShareToken();
  const now = new Date();
  const expiryDays = input.expiryDays === undefined ? 30 : input.expiryDays;
  const expiresAt = expiryDays
    ? new Date(now.getTime() + expiryDays * 24 * 60 * 60 * 1000)
    : null;
  // A newly generated link invalidates every older active link for this journey.
  await db.collection("candidateShareLinks").updateMany(
    {
      tenantId: new ObjectId(actor.tenantId),
      candidateJourneyId: journey._id,
      revokedAt: null,
    },
    { $set: { revokedAt: now, revokedBy: new ObjectId(actor.id) } },
  );
  await ShareLink.create({
    tenantId: new ObjectId(actor.tenantId),
    candidateJourneyId: journey._id,
    tokenHash: hashToken(token),
    includeBatch: input.includeBatch === true,
    viewCount: 0,
    passwordHash: input.password ? await bcrypt.hash(input.password, 12) : null,
    createdBy: new ObjectId(actor.id),
    createdAt: now,
    expiresAt,
    revokedAt: null,
  });
  await audit({
    tenantId: actor.tenantId,
    actorId: actor.id,
    action: "CREATE_SHARE_LINK",
    entityType: "candidateJourney",
    entityId: journey._id.toString(),
    summary: "Generated a candidate progress share link.",
  });
  return {
    url: `${process.env.APP_URL || "http://localhost:3000"}/share/${token}`,
    expiresAt,
  };
}

export async function revokeShareLink(id: string, actor: CurrentUser) {
  if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid share link ID.");
  const db = await getDb();
  const result = await db.collection("candidateShareLinks").updateOne(
    {
      _id: new ObjectId(id),
      tenantId: new ObjectId(actor.tenantId),
      revokedAt: null,
    },
    { $set: { revokedAt: new Date(), revokedBy: new ObjectId(actor.id) } },
  );
  if (!result.matchedCount)
    throw new HttpError(404, "Active share link not found.");
  await audit({
    tenantId: actor.tenantId,
    actorId: actor.id,
    action: "REVOKE_SHARE_LINK",
    entityType: "candidateShareLink",
    entityId: id,
    summary: "Revoked a candidate progress share link.",
  });
  return { success: true };
}

export async function getPublicCandidateProgress(
  token: string,
  password?: string,
  accessContext?: { ip?: string; userAgent?: string },
) {
  if (!/^[A-Za-z0-9_-]{35,60}$/.test(token)) return null;
  const db = await getDb();
  const link = await db.collection("candidateShareLinks").findOne({
    tokenHash: hashToken(token),
    revokedAt: null,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
  });
  if (!link) return null;
  if (
    link.passwordHash &&
    (!password || !(await bcrypt.compare(password, link.passwordHash)))
  )
    return { passwordRequired: true as const };
  const accessedAt = new Date();
  await Promise.all([
    db.collection("candidateShareAccessLogs").insertOne({
      tenantId: link.tenantId,
      shareLinkId: link._id,
      accessedAt,
      ipHash: accessContext?.ip ? hashToken(accessContext.ip) : undefined,
      userAgent: accessContext?.userAgent?.slice(0, 300),
    }),
    db
      .collection("candidateShareLinks")
      .updateOne(
        { _id: link._id, tenantId: link.tenantId },
        { $inc: { viewCount: 1 }, $set: { lastViewedAt: accessedAt } },
      ),
  ]);
  const journey = await db.collection("candidateJourneys").findOne({
    _id: link.candidateJourneyId,
    tenantId: link.tenantId,
    status: { $ne: "ARCHIVED" },
  });
  if (!journey) return null;
  const candidate = await db.collection("candidates").findOne(
    { _id: journey.candidateId, tenantId: link.tenantId, status: "ACTIVE" },
    {
      projection: {
        fullName: 1,
        desiredIndustry: 1,
        targetRoles: 1,
        careerPreferences: 1,
      },
    },
  );
  if (!candidate) return null;
  // --------------------------------------------------
  // CANDIDATE TRAINING ATTENDANCE HISTORY
  // --------------------------------------------------

  // Retrieve attendance only for this candidate journey
  // and this tenant.
  const attendanceRows = await db
    .collection("attendance")
    .find({
      tenantId: link.tenantId,
      candidateJourneyId: journey._id,
    })
    .toArray();

  // Resolve the training sessions linked to attendance.
  const sessionIds = [
    ...new Set(
      attendanceRows
        .map((row) => String(row.sessionId || ""))
        .filter((id) => ObjectId.isValid(id)),
    ),
  ].map((id) => new ObjectId(id));

  const trainingSessions = sessionIds.length
    ? await db
        .collection("trainingSessions")
        .find(
          {
            _id: { $in: sessionIds },
            tenantId: link.tenantId,
          },
          {
            projection: {
              title: 1,
              topic: 1,
              sessionDate: 1,
              startTime: 1,
              endTime: 1,
              mode: 1,
            },
          },
        )
        .toArray()
    : [];

  const sessionById = new Map(
    trainingSessions.map((session) => [String(session._id), session]),
  );

  // Build a candidate-safe attendance response.
  const attendanceHistory = attendanceRows
    .map((row) => {
      const session = sessionById.get(String(row.sessionId));

      return {
        sessionId: String(row.sessionId),

        sessionTitle: String(session?.title || "Training session"),

        topic: session?.topic ? String(session.topic) : null,

        sessionDate: toShareDate(session?.sessionDate ?? row.createdAt),

        startTime: session?.startTime ? String(session.startTime) : null,

        endTime: session?.endTime ? String(session.endTime) : null,

        mode: session?.mode ? String(session.mode) : null,

        status: String(row.status || "RECORDED"),

        remarks: typeof row.remarks === "string" ? row.remarks.trim() : "",

        recordedAt: toShareDate(row.updatedAt ?? row.createdAt),
      };
    })
    .sort((a, b) => {
      const dateA = a.sessionDate ? Date.parse(a.sessionDate) : 0;

      const dateB = b.sessionDate ? Date.parse(b.sessionDate) : 0;

      return dateB - dateA;
    });

  const programme = journey.programmeId
    ? await db
        .collection("programmes")
        .findOne(
          { _id: journey.programmeId, tenantId: link.tenantId },
          { projection: { name: 1 } },
        )
    : null;
  let batch: { name?: string; trainerName?: string } | null = null;
  if (link.includeBatch && journey.batchId) {
    const batchDoc = await db
      .collection("batches")
      .findOne(
        { _id: journey.batchId, tenantId: link.tenantId },
        { projection: { name: 1, responsibleTrainerId: 1 } },
      );
    if (batchDoc) {
      const trainer =
        batchDoc.responsibleTrainerId &&
        ObjectId.isValid(batchDoc.responsibleTrainerId)
          ? await db
              .collection("users")
              .findOne(
                { _id: new ObjectId(batchDoc.responsibleTrainerId) },
                { projection: { name: 1 } },
              )
          : null;
      batch = { name: batchDoc.name, trainerName: trainer?.name };
    }
  }
  const assessmentRows = await db
    .collection("assessmentResults")
    .find({ tenantId: link.tenantId, candidateJourneyId: journey._id })
    .toArray();
  const assessmentIds = assessmentRows
    .map((row) => row.assessmentId)
    .filter(Boolean);
  const assessments = assessmentIds.length
    ? await db
        .collection("assessments")
        .find(
          { tenantId: link.tenantId, _id: { $in: assessmentIds } },
          { projection: { title: 1, category: 1, maxScore: 1 } },
        )
        .toArray()
    : [];
  const assessmentById = new Map(
    assessments.map((item) => [String(item._id), item]),
  );
  const tenant = await db.collection("tenants").findOne(
    { _id: link.tenantId },
    {
      projection: {
        "configuration.candidateStages": 1,
        name: 1,
        branding: 1,
      },
    },
  );
  const configuredStageRows = (tenant?.configuration?.candidateStages ||
    []) as { key: string; label: string; order?: number }[];
  const customStageNames = new Map(
    configuredStageRows.map((stage) => [stage.key, stage.label]),
  );
  const stageList = configuredStageRows.length
    ? configuredStageRows
        .slice()
        .sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
        .map((stage) => ({ key: stage.key, title: stage.label }))
    : [
        {
          key: "REGISTRATION_ASSESSMENT",
          title: "Registration & Initial Assessment",
        },
        {
          key: "TRAINING_SKILL_DEVELOPMENT",
          title: "Training & Skill Development",
        },
        {
          key: "JOB_APPLICATIONS_INTERVIEWS",
          title: "Job Applications & Interviews",
        },
        { key: "OFFER_PLACEMENT", title: "Offer & Placement" },
      ];
  const stageNames: Record<string, string> = {
    REGISTRATION_ASSESSMENT: "Registration & Initial Assessment",
    TRAINING_SKILL_DEVELOPMENT: "Training & Skill Development",
    JOB_APPLICATIONS_INTERVIEWS: "Job Applications & Interviews",
    OFFER_PLACEMENT: "Offer & Placement",
  };
  return {
    passwordRequired: false as const,
    tenantName: tenant?.name || "Candidate360",
    branding: tenant?.branding || null,
    candidateName: candidate.fullName,
    desiredIndustry: candidate.desiredIndustry,
    targetRole: Array.isArray(candidate.targetRoles)
      ? candidate.targetRoles[0] || "Career pathway"
      : "Career pathway",
    attendanceHistory,
    programmeName: programme?.name || null,
    currentStage:
      customStageNames.get(String(journey.currentStage)) ||
      stageNames[String(journey.currentStage)] ||
      "Journey in progress",
    currentStageKey: journey.currentStage,
    status: journey.status,
    completion: Number(journey.journeyCompletionPercentage || 0),
    stages: stageList.map((stage, index) => {
      const currentIndex = stageList.findIndex(
        (item) => item.key === String(journey.currentStage),
      );
      return {
        ...stage,
        status:
          index < currentIndex
            ? "COMPLETED"
            : index === currentIndex
              ? "IN_PROGRESS"
              : "UPCOMING",
      };
    }),
    batch,
    assessmentScores: assessmentRows.map((row) => ({
      title:
        assessmentById.get(String(row.assessmentId))?.title || "Assessment",
      category:
        assessmentById.get(String(row.assessmentId))?.category || "ASSESSMENT",
      score: row.score,
      maxScore:
        assessmentById.get(String(row.assessmentId))?.maxScore ??
        row.maxScore ??
        null,
      evaluatedAt: row.evaluatedAt || row.updatedAt,
    })),
    updatedAt: journey.updatedAt,
  };
}
