import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError } from "@/lib/security/http";
import { audit } from "@/lib/services/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; grantId: string }> }) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser(["ADMIN"]);
    const { id, grantId } = await params;
    if (!ObjectId.isValid(id) || !ObjectId.isValid(grantId)) throw new HttpError(400, "Invalid candidate or access grant ID.");
    const db = await getDb();
    const result = await db.collection("candidateAccessGrants").updateOne(
      { _id: new ObjectId(grantId), tenantId: new ObjectId(user.tenantId), candidateId: new ObjectId(id), status: "ACTIVE" },
      { $set: { status: "REVOKED", revokedAt: new Date(), revokedBy: new ObjectId(user.id), updatedAt: new Date() } },
    );
    if (!result.matchedCount) throw new HttpError(404, "Active access grant not found.");
    await audit({ tenantId: user.tenantId, actorId: user.id, action: "REVOKE_CANDIDATE_ACCESS", entityType: "candidate", entityId: id, summary: "Revoked a Trainer's explicit candidate access.", metadata: { grantId } });
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
