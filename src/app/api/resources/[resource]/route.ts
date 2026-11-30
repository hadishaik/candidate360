import { NextResponse } from "next/server";
import { ensureIndexes } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { createResource, listResource } from "@/lib/services/resources";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ resource: string }> }) {
  try {
    await ensureIndexes();
    const user = await requireUser();
    if (user.role === "SUPER_ADMIN" || user.role === "CANDIDATE") throw new HttpError(403, "This account cannot access tenant workspace records.");
    const { resource } = await params;
    const url = new URL(request.url);
    const requestedPage = Number(url.searchParams.get("page") || 1);
    const requestedPageSize = Number(url.searchParams.get("pageSize") || 20);
    const page = Number.isFinite(requestedPage) ? Math.max(1, Math.min(5000, Math.floor(requestedPage))) : 1;
    const pageSize = Number.isFinite(requestedPageSize) ? Math.max(1, Math.min(100, Math.floor(requestedPageSize))) : 20;
    const result = await listResource(resource, user, url.searchParams.get("search") || "", page, pageSize);
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request, { params }: { params: Promise<{ resource: string }> }) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const user = await requireUser();
    if (user.role === "SUPER_ADMIN" || user.role === "CANDIDATE") throw new HttpError(403, "This account cannot access tenant workspace records.");
    const { resource } = await params;
    const result = await createResource(resource, await readJson(request), user);
    return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
