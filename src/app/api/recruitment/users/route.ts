import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { jsonError, HttpError } from "@/lib/security/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await ensureIndexes();
    const user = await requireUser(["ADMIN", "RECRUITER"]);
    const requestedRole = new URL(request.url).searchParams.get("role");
    if (requestedRole && !["TENANT_ADMIN", "ADMIN", "RECRUITER", "TRAINER", "INTERVIEWER"].includes(requestedRole))
      throw new HttpError(400, "Invalid team role filter.");
    const roles = requestedRole ? [requestedRole] : ["TENANT_ADMIN", "ADMIN", "RECRUITER", "TRAINER"];
    const rows = await (await getDb()).collection("users").find(
      { tenantId: new ObjectId(user.tenantId), role: { $in: roles }, status: "ACTIVE" },
      { projection: { name: 1, email: 1, role: 1 } },
    ).sort({ name: 1 }).limit(200).toArray();
    return NextResponse.json({ items: rows.map((row) => ({ _id: String(row._id), name: row.name, email: row.email, role: row.role })) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}
