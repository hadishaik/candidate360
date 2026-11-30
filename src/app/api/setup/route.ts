import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { ensureDefaultTenant, ensureIndexes, getDb } from "@/lib/db/mongodb";
import {
  assertSameOrigin,
  HttpError,
  jsonError,
  readJson,
} from "@/lib/security/http";
import { rateLimit } from "@/lib/security/rate-limit";

import type { Document } from "mongodb";

export const runtime = "nodejs";

const schema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  password: z
    .string()
    .min(12)
    .max(128)
    .regex(/[a-z]/)
    .regex(/[A-Z]/)
    .regex(/[0-9]/),
});

export async function GET() {
  try {
    await ensureIndexes();
    const count = await (await getDb()).collection("users").countDocuments();
    return NextResponse.json(
      { setupRequired: count === 0 },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const allowed = await rateLimit("initial-admin-setup", 5, 60 * 60 * 1000);
    if (!allowed)
      throw new HttpError(429, "Too many setup attempts. Try again later.");
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success)
      throw new HttpError(
        400,
        parsed.error.issues[0]?.message || "Invalid setup data.",
      );
    const db = await getDb();
    const now = new Date();
    try {
     await db
  .collection<{ _id: string; expiresAt: Date } & Document>("systemLocks")
  .insertOne({
    _id: "initial-admin-setup",
    expiresAt: new Date(now.getTime() + 2 * 60 * 1000),
  });
    } catch {
      throw new HttpError(
        409,
        "Initial setup is already running or has been completed.",
      );
    }
    try {
      if ((await db.collection("users").countDocuments()) !== 0)
        throw new HttpError(409, "Initial setup has already been completed.");
      const tenant = await ensureDefaultTenant();
      const passwordHash = await bcrypt.hash(parsed.data.password, 12);
      const result = await db.collection("users").insertOne({
        tenantId: tenant._id,
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash,
        role: "TENANT_ADMIN",
        status: "ACTIVE",
        mustChangePassword: false,
        sessionVersion: 0,
        createdAt: now,
        updatedAt: now,
      });
      await db
        .collection("auditLogs")
        .insertOne({
          tenantId: tenant._id,
          actorId: result.insertedId,
          action: "INITIAL_SETUP",
          entityType: "user",
          entityId: result.insertedId,
          summary: "Created the initial administrator account.",
          createdAt: now,
        });
      return NextResponse.json({ success: true }, { status: 201 });
    } finally {
     await db
  .collection<{ _id: string; expiresAt: Date } & Document>("systemLocks")
  .deleteOne({ _id: "initial-admin-setup" });
    }
  } catch (error) {
    return jsonError(error);
  }
}
