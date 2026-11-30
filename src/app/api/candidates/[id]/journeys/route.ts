import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { CandidateJourney } from "@/lib/db/models";
import { z } from "zod";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import {
  assertSameOrigin,
  HttpError,
  jsonError,
  readJson,
} from "@/lib/security/http";
import {
  initialMilestones,
  calculateJourneyCompletion,
} from "@/lib/utils/journey";
import { audit, candidateActivity } from "@/lib/services/audit";

export const runtime = "nodejs";
const schema = z.object({
  programmeId: z.string().optional().or(z.literal("")),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser(["ADMIN"]);
    const { id } = await params;
    if (!ObjectId.isValid(id))
      throw new HttpError(400, "Invalid candidate ID.");
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success)
      throw new HttpError(
        400,
        parsed.error.issues[0]?.message || "Invalid journey request.",
      );
    const db = await getDb();
    const candidate = await db
      .collection("candidates")
      .findOne(
        {
          _id: new ObjectId(id),
          tenantId: new ObjectId(user.tenantId),
          status: "ACTIVE",
        },
        { projection: { _id: 1 } },
      );
    if (!candidate) throw new HttpError(404, "Active candidate not found.");
    const active = await db
      .collection("candidateJourneys")
      .findOne(
        {
          tenantId: new ObjectId(user.tenantId),
          candidateId: candidate._id,
          status: "ACTIVE",
        },
        { projection: { _id: 1 } },
      );
    if (active)
      throw new HttpError(
        409,
        "This candidate already has an active journey. Complete or close it before starting another.",
      );
    let programmeId: ObjectId | null = null;
    if (parsed.data.programmeId) {
      if (!ObjectId.isValid(parsed.data.programmeId))
        throw new HttpError(400, "Invalid programme selection.");
      const programme = await db
        .collection("programmes")
        .findOne(
          {
            _id: new ObjectId(parsed.data.programmeId),
            tenantId: new ObjectId(user.tenantId),
            status: "ACTIVE",
          },
          { projection: { _id: 1 } },
        );
      if (!programme)
        throw new HttpError(400, "Selected programme is not active.");
      programmeId = programme._id;
    }
    const tenant = await db
      .collection("tenants")
      .findOne(
        { _id: new ObjectId(user.tenantId) },
        { projection: { "configuration.candidateStages": 1 } },
      );
    const configuredStages = tenant?.configuration?.candidateStages as
      | { key?: string; order?: number }[]
      | undefined;
    const initialStage =
      configuredStages
        ?.slice()
        .sort((a, b) => Number(a.order || 0) - Number(b.order || 0))[0]?.key ||
      "REGISTRATION_ASSESSMENT";
    const milestones = initialMilestones();
    const now = new Date();
    const createdJourney = await CandidateJourney.create({
      tenantId: new ObjectId(user.tenantId),
      candidateId: candidate._id,
      status: "ACTIVE",
      currentStage: initialStage,
      programmeId,
      batchId: null,
      milestones,
      journeyCompletionPercentage: calculateJourneyCompletion(milestones),
      performanceScore: null,
      jobReadinessScore: null,
      createdAt: now,
      updatedAt: now,
      createdBy: new ObjectId(user.id),
      updatedBy: new ObjectId(user.id),
    });
    await candidateActivity(
      id,
      user.id,
      "NEW_JOURNEY_CREATED",
      "A new candidate journey was started.",
      user.tenantId,
    );
    await audit({
      tenantId: user.tenantId,
      actorId: user.id,
      action: "CREATE_JOURNEY",
      entityType: "candidateJourney",
      entityId: String(createdJourney._id),
      summary: "Started a new journey for an existing candidate.",
    });
    return NextResponse.json(
      { id: String(createdJourney._id) },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code: number }).code === 11000
    )
      return NextResponse.json(
        { error: "This candidate already has an active journey." },
        { status: 409 },
      );
    return jsonError(error);
  }
}
