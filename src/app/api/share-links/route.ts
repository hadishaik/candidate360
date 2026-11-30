import { NextResponse } from "next/server";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { ObjectId } from "mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { createCandidateShareLink } from "@/lib/services/shares";
import { z } from "zod";

export const runtime = "nodejs";
const schema = z.object({ candidateJourneyId: z.string(), expiryDays: z.union([z.literal(7), z.literal(30), z.literal(90)]).nullable().optional(), includeBatch: z.boolean().optional(), password: z.string().min(8).max(128).optional() });


export async function GET(request: Request) {
  try {
    await ensureIndexes();
    const user = await requireUser(["TENANT_ADMIN", "ADMIN"]);
    const journeyId = new URL(request.url).searchParams.get("candidateJourneyId");
    if (!journeyId || !/^[a-f\d]{24}$/i.test(journeyId)) throw new HttpError(400, "A valid candidate journey ID is required.");
    const rows = await (await getDb()).collection("candidateShareLinks").find({ tenantId: new ObjectId(user.tenantId), candidateJourneyId: new ObjectId(journeyId) }, { projection: { tokenHash: 0 } }).sort({ createdAt: -1 }).limit(20).toArray();
    return NextResponse.json({ items: rows.map((row) => ({ id: String(row._id), createdAt: row.createdAt, expiresAt: row.expiresAt, revokedAt: row.revokedAt, includeBatch: Boolean(row.includeBatch), viewCount: Number(row.viewCount || 0), lastViewedAt: row.lastViewedAt })) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser(["TENANT_ADMIN", "ADMIN"]);
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Invalid share link request.");
    const result = await createCandidateShareLink(parsed.data, user);
    return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
