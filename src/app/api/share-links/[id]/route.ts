import { NextResponse } from "next/server";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, jsonError } from "@/lib/security/http";
import { revokeShareLink } from "@/lib/services/shares";

export const runtime = "nodejs";
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireUser(["ADMIN"]);
    const { id } = await params;
    return NextResponse.json(await revokeShareLink(id, user));
  } catch (error) { return jsonError(error); }
}
