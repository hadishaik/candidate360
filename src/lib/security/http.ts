import { NextResponse } from "next/server";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); this.name = "HttpError"; }
}

export function jsonError(error: unknown): NextResponse {
  if (error instanceof HttpError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error("Request failed", error);
  return NextResponse.json({ error: "An unexpected error occurred." }, { status: 500 });
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) {
    const fetchSite = request.headers.get("sec-fetch-site");
    if (fetchSite === "cross-site") throw new HttpError(403, "Cross-origin request blocked.");
    return;
  }
  const requestUrl = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const host = forwardedHost || request.headers.get("host") || requestUrl.host;
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const protocol = forwardedProto || requestUrl.protocol.replace(":", "");
  const expected = `${protocol}://${host}`;
  if (new URL(origin).origin !== new URL(expected).origin) throw new HttpError(403, "Cross-origin request blocked.");
}

export async function readJson(request: Request): Promise<unknown> {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) throw new HttpError(415, "Content-Type must be application/json.");
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > 1_000_000) throw new HttpError(413, "Request body is too large.");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > 1_000_000) throw new HttpError(413, "Request body is too large.");
  try { return JSON.parse(raw) as unknown; } catch { throw new HttpError(400, "Invalid JSON request body."); }
}
