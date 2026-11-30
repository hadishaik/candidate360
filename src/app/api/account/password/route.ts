import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { audit } from "@/lib/services/audit";

export const runtime = "nodejs";
const schema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: z.string().min(12).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/) });

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Invalid password.");
    if (parsed.data.currentPassword === parsed.data.newPassword) throw new HttpError(400, "Choose a password different from your current password.");
    const db = await getDb();
    const existing = await db.collection("users").findOne({ _id: new ObjectId(user.id) });
    if (!existing?.passwordHash || !(await bcrypt.compare(parsed.data.currentPassword, existing.passwordHash))) throw new HttpError(400, "Current password is incorrect.");
    await db.collection("users").updateOne({ _id: existing._id }, { $set: { passwordHash: await bcrypt.hash(parsed.data.newPassword, 12), mustChangePassword: false, updatedAt: new Date() }, $inc: { sessionVersion: 1 } });
    await audit({ tenantId: user.tenantId, actorId: user.id, action: "CHANGE_PASSWORD", entityType: "user", entityId: user.id, summary: "Changed account password and invalidated prior sessions." });
    return NextResponse.json({ success: true, signInAgain: true });
  } catch (error) { return jsonError(error); }
}
