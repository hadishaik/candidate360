import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { assertTrainerOwnsBatch } from "@/lib/services/permissions";
import { audit } from "@/lib/services/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  assessmentId: z.string(),
  results: z.array(z.object({
    candidateJourneyId: z.string(),
    score: z.coerce.number().min(0),
    feedback: z.string().max(2000).optional(),
  })).min(1).max(200),
}).superRefine((value, context) => {
  const ids = value.results.map((result) => result.candidateJourneyId);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: "custom", path: ["results"], message: "Duplicate candidate rows were submitted." });
});

export async function GET(request: Request) {
  try {
    await ensureIndexes();
    const user = await requireUser();
    const assessmentId = new URL(request.url).searchParams.get("assessmentId") || "";
    if (!ObjectId.isValid(assessmentId)) throw new HttpError(400, "A valid assessment is required.");
    const db = await getDb();
    const assessment = await db.collection("assessments").findOne({ _id: new ObjectId(assessmentId), tenantId: new ObjectId(user.tenantId) }, { projection: { _id: 1, batchId: 1 } });
    if (!assessment) throw new HttpError(404, "Assessment not found.");
    await assertTrainerOwnsBatch(user, String(assessment.batchId));
    const rows = await db.collection("assessmentResults").find({ tenantId: new ObjectId(user.tenantId), assessmentId: assessment._id }).toArray();
    return NextResponse.json({ items: rows.map((row) => ({
      candidateJourneyId: String(row.candidateJourneyId),
      score: Number(row.score),
      feedback: row.feedback || "",
    })) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser();
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Invalid assessment results.");
    if (!ObjectId.isValid(parsed.data.assessmentId) || parsed.data.results.some((result) => !ObjectId.isValid(result.candidateJourneyId))) {
      throw new HttpError(400, "Invalid assessment or journey ID.");
    }
    const db = await getDb();
    const assessment = await db.collection("assessments").findOne({ _id: new ObjectId(parsed.data.assessmentId), tenantId: new ObjectId(user.tenantId) });
    if (!assessment) throw new HttpError(404, "Assessment not found.");
    await assertTrainerOwnsBatch(user, String(assessment.batchId));
    if (parsed.data.results.some((item) => item.score > Number(assessment.maxScore))) throw new HttpError(400, "A score exceeds the assessment maximum.");
    const journeyIds = parsed.data.results.map((result) => new ObjectId(result.candidateJourneyId));
    const validCount = await db.collection("batchEnrollments").countDocuments({ tenantId: new ObjectId(user.tenantId), batchId: assessment.batchId, candidateJourneyId: { $in: journeyIds }, status: "ACTIVE" });
    if (validCount !== journeyIds.length) throw new HttpError(400, "Results can only be recorded for active batch enrolments.");
    const now = new Date();
    await db.collection("assessmentResults").bulkWrite(parsed.data.results.map((item) => ({
      updateOne: {
        filter: { tenantId: new ObjectId(user.tenantId), assessmentId: assessment._id, candidateJourneyId: new ObjectId(item.candidateJourneyId) },
        update: {
          $set: {
            score: item.score,
            maxScore: assessment.maxScore,
            feedback: item.feedback || "",
            evaluatorId: new ObjectId(user.id),
            evaluatedAt: now,
            updatedAt: now,
          },
          $setOnInsert: { tenantId: new ObjectId(user.tenantId), createdAt: now },
        },
        upsert: true,
      },
    })));
    await audit({ tenantId: user.tenantId, actorId: user.id, action: "SAVE_ASSESSMENT_RESULTS", entityType: "assessment", entityId: assessment._id.toString(), summary: `Saved ${parsed.data.results.length} assessment result(s).` });
    return NextResponse.json({ success: true, saved: parsed.data.results.length }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return jsonError(error);
  }
}
