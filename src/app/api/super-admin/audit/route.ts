import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { jsonError } from "@/lib/security/http";
export const dynamic = "force-dynamic";
export async function GET(request: Request) { try { await requireUser(["SUPER_ADMIN"]); const url = new URL(request.url); const tenantId = url.searchParams.get("tenantId"); const page = Math.max(1, Math.min(500, Number(url.searchParams.get("page") || 1))); const filter = tenantId && ObjectId.isValid(tenantId) ? { tenantId: new ObjectId(tenantId) } : {}; const db = await getDb(); const [items,total] = await Promise.all([db.collection("auditLogs").find(filter).sort({ createdAt: -1 }).skip((page-1)*50).limit(50).toArray(),db.collection("auditLogs").countDocuments(filter)]); return NextResponse.json({items:items.map(x=>({...x,_id:String(x._id),tenantId:x.tenantId?String(x.tenantId):null,actorId:x.actorId?String(x.actorId):null})),total,page,pageSize:50},{headers:{"Cache-Control":"no-store"}}); } catch(error) { return jsonError(error); } }
