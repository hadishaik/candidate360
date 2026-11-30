import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { ObjectId } from "mongodb";
import { User } from "@/lib/db/models";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { audit } from "@/lib/services/audit";

export const runtime = "nodejs";
const schema = z.object({ name: z.string().trim().min(2).max(120), email: z.email().max(254).transform((v) => v.toLowerCase()), password: z.string().min(12).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/), role: z.enum(["RECRUITER", "TRAINER", "INTERVIEWER"]).default("TRAINER") });

export async function GET() {
  try {
    await ensureIndexes();
    const actor = await requireUser(["ADMIN"]);
    const rows = await (await getDb()).collection("users").find({ tenantId: new ObjectId(actor.tenantId), role: { $in: ["RECRUITER", "TRAINER", "INTERVIEWER"] } }, { projection: { name: 1, email: 1, role: 1, status: 1, lastLoginAt: 1, createdAt: 1 } }).sort({ createdAt: -1 }).toArray();
    return NextResponse.json({ items: rows.map((r) => ({ id: String(r._id), name: r.name, email: r.email, role: r.role, status: r.status, lastLoginAt: r.lastLoginAt, createdAt: r.createdAt })) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const actor = await requireUser(["ADMIN"]);
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Invalid user data.");
    const db = await getDb();
    if (await db.collection("users").findOne({ tenantId: new ObjectId(actor.tenantId), email: parsed.data.email })) throw new HttpError(409, "An account with this email already exists.");
    const tenant = await db.collection("tenants").findOne({ _id: new ObjectId(actor.tenantId) });
    const seats = await db.collection("users").countDocuments({ tenantId: new ObjectId(actor.tenantId), status: "ACTIVE" });
    if (seats >= Number(tenant?.subscription?.seatsLimit || 5)) throw new HttpError(402, "Your plan user-seat limit has been reached. Upgrade your subscription to add more users.");
    const now = new Date();
    const created = await User.create({ tenantId: new ObjectId(actor.tenantId), ...parsed.data, passwordHash: await bcrypt.hash(parsed.data.password, 12), status: "ACTIVE", mustChangePassword: true, sessionVersion: 0, createdAt: now, updatedAt: now, createdBy: new ObjectId(actor.id) });
    await audit({ tenantId: actor.tenantId, actorId: actor.id, action: "CREATE_TEAM_MEMBER", entityType: "user", entityId: String(created._id), summary: `Created ${parsed.data.role} account ${parsed.data.email}.` });
    return NextResponse.json({ id: String(created._id) }, { status: 201 });
  } catch (error) { return jsonError(error); }
}
