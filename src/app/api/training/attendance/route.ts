import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import {
  assertSameOrigin,
  HttpError,
  jsonError,
  readJson,
} from "@/lib/security/http";
import { assertTrainerOwnsBatch } from "@/lib/services/permissions";
import { audit } from "@/lib/services/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z
  .object({
    sessionId: z.string(),
    records: z
      .array(
        z.object({
          candidateJourneyId: z.string(),
          status: z.enum(["PRESENT", "ABSENT", "LATE", "EXCUSED"]),
          remarks: z.string().max(300).optional(),
        }),
      )
      .min(1)
      .max(200),
  })
  .superRefine((value, context) => {
    const ids = value.records.map((record) => record.candidateJourneyId);
    if (new Set(ids).size !== ids.length)
      context.addIssue({
        code: "custom",
        path: ["records"],
        message: "Duplicate candidate rows were submitted.",
      });
  });

export async function GET(request: Request) {
  try {
    await ensureIndexes();
    const user = await requireUser(["ADMIN", "TRAINER"]);
    const sessionId = new URL(request.url).searchParams.get("sessionId") || "";
    if (!ObjectId.isValid(sessionId))
      throw new HttpError(400, "A valid training session is required.");
    const db = await getDb();
    const session = await db
      .collection("trainingSessions")
      .findOne(
        { _id: new ObjectId(sessionId), tenantId: new ObjectId(user.tenantId) },
        { projection: { _id: 1, batchId: 1 } },
      );
    if (!session) throw new HttpError(404, "Training session not found.");
    await assertTrainerOwnsBatch(user, String(session.batchId));
    const rows = await db
      .collection("attendance")
      .find({ tenantId: new ObjectId(user.tenantId), sessionId: session._id })
      .toArray();
    return NextResponse.json(
      {
        items: rows.map((row) => ({
          candidateJourneyId: String(row.candidateJourneyId),
          status: row.status,
          remarks: row.remarks || "",
        })),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser(["ADMIN", "TRAINER"]);
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success)
      throw new HttpError(
        400,
        parsed.error.issues[0]?.message || "Invalid attendance data.",
      );
    if (
      !ObjectId.isValid(parsed.data.sessionId) ||
      parsed.data.records.some(
        (record) => !ObjectId.isValid(record.candidateJourneyId),
      )
    ) {
      throw new HttpError(400, "Invalid session or journey ID.");
    }
    const db = await getDb();
    const session = await db.collection("trainingSessions").findOne({
      _id: new ObjectId(parsed.data.sessionId),
      tenantId: new ObjectId(user.tenantId),
    });
    if (!session) throw new HttpError(404, "Training session not found.");
    if (session.status === "CANCELLED")
      throw new HttpError(
        400,
        "Attendance cannot be recorded for a cancelled session.",
      );
    await assertTrainerOwnsBatch(user, String(session.batchId));
    const journeyIds = parsed.data.records.map(
      (record) => new ObjectId(record.candidateJourneyId),
    );
    const validEnrollments = await db
      .collection("batchEnrollments")
      .find({
        tenantId: new ObjectId(user.tenantId),
        batchId: session.batchId,
        candidateJourneyId: { $in: journeyIds },
        status: "ACTIVE",
      })
      .toArray();
    if (validEnrollments.length !== journeyIds.length)
      throw new HttpError(
        400,
        "Attendance can only be recorded for active batch enrolments.",
      );
    const now = new Date();
    const operations = parsed.data.records.map((record) => ({
      updateOne: {
        filter: {
          tenantId: new ObjectId(user.tenantId),
          sessionId: session._id,
          candidateJourneyId: new ObjectId(record.candidateJourneyId),
        },
        update: {
          $set: {
            batchId: session.batchId,
            status: record.status,
            remarks: record.remarks || "",
            updatedAt: now,
            updatedBy: new ObjectId(user.id),
          },
          $setOnInsert: {
            tenantId: new ObjectId(user.tenantId),
            createdAt: now,
            createdBy: new ObjectId(user.id),
          },
        },
        upsert: true,
      },
    }));
    await db.collection("attendance").bulkWrite(operations);
    await audit({
      tenantId: user.tenantId,
      actorId: user.id,
      action: "RECORD_ATTENDANCE",
      entityType: "trainingSession",
      entityId: session._id.toString(),
      summary: `Recorded attendance for ${operations.length} candidate(s).`,
    });
    return NextResponse.json(
      { success: true, saved: operations.length },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return jsonError(error);
  }
}
