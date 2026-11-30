import { NextResponse } from "next/server";
import { z } from "zod";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/db/mongodb";
import { requireUser, requirePermission } from "@/lib/authz";
import {
  assertSameOrigin,
  HttpError,
  jsonError,
  readJson,
} from "@/lib/security/http";
import { audit } from "@/lib/services/audit";
export const runtime = "nodejs";
const schema = z.object({
  candidateIds: z
    .array(z.string().regex(/^[a-f\d]{24}$/i))
    .min(1)
    .max(100),
  status: z.enum(["ACTIVE", "ARCHIVED"]),
});
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser(["ADMIN", "RECRUITER"]);
    requirePermission(user, "candidates:write");
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success)
      throw new HttpError(
        400,
        parsed.error.issues[0]?.message || "Invalid bulk update.",
      );
    const ids = [...new Set(parsed.data.candidateIds)].map(
      (id) => new ObjectId(id),
    );
    const db = await getDb();
    const tenantId = new ObjectId(user.tenantId);
    const found = await db
      .collection("candidates")
      .countDocuments({ tenantId, _id: { $in: ids } });
    if (found !== ids.length)
      throw new HttpError(
        404,
        "One or more candidates were not found in this tenant. No records were changed.",
      );
    const result = await db
      .collection("candidates")
      .updateMany(
        { tenantId, _id: { $in: ids } },
        {
          $set: {
            status: parsed.data.status,
            updatedAt: new Date(),
            updatedBy: new ObjectId(user.id),
          },
        },
      );
    if (parsed.data.status === "ARCHIVED") {
      await db
        .collection("candidateJourneys")
        .updateMany(
          { tenantId, candidateId: { $in: ids } },
          { $set: { status: "ARCHIVED", updatedAt: new Date() } },
        );
      await db.collection("candidateShareLinks").updateMany(
        {
          tenantId,
          revokedAt: null,
          candidateJourneyId: {
            $in: (
              await db
                .collection("candidateJourneys")
                .find(
                  { tenantId, candidateId: { $in: ids } },
                  { projection: { _id: 1 } },
                )
                .toArray()
            ).map((j) => j._id),
          },
        },
        { $set: { revokedAt: new Date(), revokedBy: new ObjectId(user.id) } },
      );
    }
    await audit({
      tenantId: user.tenantId,
      actorId: user.id,
      action: "BULK_CANDIDATE_STATUS_UPDATE",
      entityType: "candidate",
      summary: `Bulk changed ${result.modifiedCount} candidate status value(s) to ${parsed.data.status}.`,
      metadata: {
        candidateIds: ids.map(String),
        count: result.modifiedCount,
        status: parsed.data.status,
      },
    });
    return NextResponse.json({ success: true, updated: result.modifiedCount });
  } catch (error) {
    return jsonError(error);
  }
}
