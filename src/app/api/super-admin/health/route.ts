import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { requireUser } from "@/lib/authz";
import { jsonError } from "@/lib/security/http";
import { getDb } from "@/lib/db/mongodb";
export const dynamic = "force-dynamic";
export async function GET() { try { await requireUser(["SUPER_ADMIN"]); const db = await getDb(); const [tenants, users, candidates] = await Promise.all([db.collection("tenants").countDocuments(), db.collection("users").countDocuments(), db.collection("candidates").countDocuments()]); return NextResponse.json({ database: mongoose.connection.readyState === 1 ? "connected" : "disconnected", uptimeSeconds: Math.floor(process.uptime()), tenants, users, candidates, checkedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } }); } catch (error) { return jsonError(error); } }
