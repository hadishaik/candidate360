import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { User } from "@/lib/db/models";
import { getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { audit } from "@/lib/services/audit";
import { z } from "zod";

export const runtime = "nodejs";
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireUser(["ADMIN"]);
    const { id } = await params;
    if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid user ID.");
    const parsed = z.object({ status: z.enum(["ACTIVE", "SUSPENDED"]) }).safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, "Invalid user status.");
    if (actor.id === id && parsed.data.status === "SUSPENDED") throw new HttpError(400, "You cannot suspend your own account.");
    const db = await getDb();
    const target = await db.collection("users").findOne({ _id: new ObjectId(id), tenantId: new ObjectId(actor.tenantId), role: { $in: ["RECRUITER", "TRAINER", "INTERVIEWER"] } }, { projection: { role: 1 } });
    if (!target) throw new HttpError(404, "Team account not found.");
    const result = await User.updateOne({ _id: new ObjectId(id), tenantId: new ObjectId(actor.tenantId), role: target.role }, { $set: { status: parsed.data.status, updatedAt: new Date(), updatedBy: new ObjectId(actor.id) } });
    if (!result.matchedCount) throw new HttpError(404, "Team account not found.");
    if (parsed.data.status === "SUSPENDED" && target.role === "TRAINER") {
      const now = new Date();
      await db.collection("batchTrainerAssignments").updateMany({ tenantId: new ObjectId(actor.tenantId), trainerId: new ObjectId(id), status: "ACTIVE" }, { $set: { status: "ENDED", endedAt: now, endedBy: new ObjectId(actor.id), endReason: "TRAINER_SUSPENDED" } });
      await db.collection("batches").updateMany({ tenantId: new ObjectId(actor.tenantId), responsibleTrainerId: id }, { $set: { responsibleTrainerId: "", updatedAt: now, updatedBy: new ObjectId(actor.id) } });
    }
    await audit({ tenantId: actor.tenantId, actorId: actor.id, action: "UPDATE_USER_STATUS", entityType: "user", entityId: id, summary: `Changed team member status to ${parsed.data.status}.` });
    return NextResponse.json({ success: true });
  } catch (error) { return jsonError(error); }
}
