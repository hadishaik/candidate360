import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { audit } from "@/lib/services/audit";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const grantSchema = z.object({
  userId: z.string().regex(/^[a-f\d]{24}$/i),
  reason: z.string().trim().max(500).optional().default(""),
  expiresAt: z.string().datetime().optional().or(z.literal("")),
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await ensureIndexes();
    const user = await requireUser(["ADMIN"]);
    const { id } = await params;
    if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid candidate ID.");
    const db = await getDb();
    const tenantId = new ObjectId(user.tenantId);
    const candidate = await db.collection("candidates").findOne(
      { _id: new ObjectId(id), tenantId, status: { $ne: "ARCHIVED" } },
      { projection: { _id: 1 } },
    );
    if (!candidate) throw new HttpError(404, "Candidate not found.");
    const [grants, trainers] = await Promise.all([
      db.collection("candidateAccessGrants").find(
        { tenantId, candidateId: candidate._id, status: "ACTIVE", $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: new Date() } }] },
        { projection: { userId: 1, reason: 1, grantedAt: 1, expiresAt: 1, grantedBy: 1 } },
      ).sort({ grantedAt: -1 }).toArray(),
      db.collection("users").find(
        { tenantId, role: "TRAINER", status: "ACTIVE" },
        { projection: { name: 1, email: 1 } },
      ).sort({ name: 1 }).toArray(),
    ]);
    return NextResponse.json({
      grants: grants.map((grant) => ({
        id: String(grant._id), userId: String(grant.userId), reason: grant.reason || "",
        grantedAt: grant.grantedAt, expiresAt: grant.expiresAt || null,
      })),
      trainers: trainers.map((trainer) => ({ id: String(trainer._id), name: trainer.name, email: trainer.email })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser(["ADMIN"]);
    const { id } = await params;
    if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid candidate ID.");
    const parsed = grantSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Invalid trainer access request.");
    const db = await getDb();
    const tenantId = new ObjectId(user.tenantId);
    const candidate = await db.collection("candidates").findOne(
      { _id: new ObjectId(id), tenantId, status: { $ne: "ARCHIVED" } },
      { projection: { _id: 1, fullName: 1 } },
    );
    if (!candidate) throw new HttpError(404, "Candidate not found.");
    const trainer = await db.collection("users").findOne({
      _id: new ObjectId(parsed.data.userId), tenantId, role: "TRAINER", status: "ACTIVE",
    }, { projection: { _id: 1 } });
    if (!trainer) throw new HttpError(400, "Select an active Trainer from this tenant.");
    const expiresAt = parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : undefined;
    if (expiresAt && expiresAt.getTime() <= Date.now()) throw new HttpError(400, "Grant expiry must be in the future.");
    const now = new Date();
    // Expired grants no longer consume the unique active-grant slot.
    await db.collection("candidateAccessGrants").updateMany(
      { tenantId, candidateId: candidate._id, userId: trainer._id, status: "ACTIVE", expiresAt: { $lte: now } },
      { $set: { status: "EXPIRED", updatedAt: now } },
    );
    try {
      await db.collection("candidateAccessGrants").insertOne({
        tenantId, candidateId: candidate._id, userId: trainer._id, status: "ACTIVE",
        reason: parsed.data.reason, grantedBy: new ObjectId(user.id), grantedAt: now,
        ...(expiresAt ? { expiresAt } : {}), createdAt: now, updatedAt: now,
      });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && (error as { code: number }).code === 11000)
        throw new HttpError(409, "This Trainer already has active access to the candidate.");
      throw error;
    }
    await audit({ tenantId: user.tenantId, actorId: user.id, action: "GRANT_CANDIDATE_ACCESS", entityType: "candidate", entityId: id, summary: "Granted a Trainer explicit access to a candidate.", metadata: { trainerId: parsed.data.userId, reason: parsed.data.reason } });
    return NextResponse.json({ success: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
