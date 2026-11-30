import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { audit } from "@/lib/services/audit";
import { APP_CONFIG_CATEGORIES, DEFAULT_APP_OPTIONS, isAppConfigCategory, optionKey } from "@/lib/config/options";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  category: z.string().refine(isAppConfigCategory, "Select a valid configuration category."),
  label: z.string().trim().min(2).max(120),
});

async function ensureDefaults(tenantId: ObjectId, category?: string) {
  const db = await getDb();
  const categories = category && isAppConfigCategory(category) ? [category] : APP_CONFIG_CATEGORIES.map((item) => item.value);
  const writes = categories.flatMap((key) => DEFAULT_APP_OPTIONS[key].map((label) => ({
    updateOne: {
      filter: { tenantId, category: key, key: optionKey(label) },
      update: { $setOnInsert: { tenantId, category: key, key: optionKey(label), label, value: label, status: "ACTIVE", isDefault: true, createdAt: new Date(), updatedAt: new Date() } },
      upsert: true,
    },
  })));
  if (writes.length) await db.collection("appConfigOptions").bulkWrite(writes, { ordered: false });
}

export async function GET(request: Request) {
  try {
    await ensureIndexes();
    const user = await requireUser();
    const tenantId = new ObjectId(user.tenantId);
    const category = new URL(request.url).searchParams.get("category") || "";
    if (category && !isAppConfigCategory(category)) throw new HttpError(400, "Unknown configuration category.");
    await ensureDefaults(tenantId, category || undefined);
    const db = await getDb();
    const query = category ? { tenantId, category } : { tenantId };
    const items = await db.collection("appConfigOptions").find(query).sort({ category: 1, status: 1, label: 1 }).toArray();
    return NextResponse.json({ items: items.map((item) => ({ id: String(item._id), category: item.category, label: item.label, value: item.value, status: item.status, isDefault: Boolean(item.isDefault) })) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const actor = await requireUser(["SUPER_ADMIN", "TENANT_ADMIN", "ADMIN"]);
    const parsed = createSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Invalid configuration option.");
    const db = await getDb();
    const key = optionKey(parsed.data.label);
    if (!key) throw new HttpError(400, "Enter a valid option label.");
    const now = new Date();
    const result = await db.collection("appConfigOptions").updateOne(
      { tenantId: new ObjectId(actor.tenantId), category: parsed.data.category, key },
      { $set: { label: parsed.data.label, value: parsed.data.label, status: "ACTIVE", updatedAt: now }, $setOnInsert: { tenantId: new ObjectId(actor.tenantId), category: parsed.data.category, key, isDefault: false, createdAt: now, createdBy: new ObjectId(actor.id) } },
      { upsert: true },
    );
    const item = await db.collection("appConfigOptions").findOne({ tenantId: new ObjectId(actor.tenantId), category: parsed.data.category, key });
    await audit({ tenantId: actor.tenantId, actorId: actor.id, action: "UPSERT_CONFIG_OPTION", entityType: "appConfigOption", entityId: item?._id.toString(), summary: `Saved ${parsed.data.category} option ${parsed.data.label}.` });
    return NextResponse.json({ id: item?._id.toString(), created: result.upsertedCount > 0 }, { status: result.upsertedCount > 0 ? 201 : 200 });
  } catch (error) { return jsonError(error); }
}
