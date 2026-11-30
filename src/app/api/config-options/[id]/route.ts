import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/security/http";
import { audit } from "@/lib/services/audit";
import { optionKey } from "@/lib/config/options";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = z.object({ label: z.string().trim().min(2).max(120).optional(), status: z.enum(["ACTIVE", "INACTIVE"]).optional() }).refine((value) => value.label !== undefined || value.status !== undefined);

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const actor = await requireUser(["SUPER_ADMIN", "TENANT_ADMIN", "ADMIN"]);
    const { id } = await params;
    if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid configuration option ID.");
    const parsed = updateSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Invalid update.");
    const db = await getDb();
    const existing = await db.collection("appConfigOptions").findOne({ _id: new ObjectId(id), tenantId: new ObjectId(actor.tenantId) });
    if (!existing) throw new HttpError(404, "Configuration option not found.");
    const update: Record<string, unknown> = { updatedAt: new Date(), updatedBy: new ObjectId(actor.id) };
    if (parsed.data.label !== undefined) {
      if (existing.isDefault && parsed.data.label !== existing.label) throw new HttpError(400, "Default options cannot be renamed. You can disable them or add a custom option.");
      const key = optionKey(parsed.data.label);
      const duplicate = await db.collection("appConfigOptions").findOne({ tenantId: new ObjectId(actor.tenantId), category: existing.category, key, _id: { $ne: existing._id } });
      if (duplicate) throw new HttpError(409, "An option with this name already exists in this category.");
      update.label = parsed.data.label;
      update.value = parsed.data.label;
      update.key = key;
    }
    if (parsed.data.status !== undefined) update.status = parsed.data.status;
    await db.collection("appConfigOptions").updateOne({ _id: existing._id, tenantId: new ObjectId(actor.tenantId) }, { $set: update });
    await audit({ tenantId: actor.tenantId, actorId: actor.id, action: "UPDATE_CONFIG_OPTION", entityType: "appConfigOption", entityId: id, summary: `Updated ${String(existing.category)} configuration option.` });
    return NextResponse.json({ success: true });
  } catch (error) { return jsonError(error); }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();
    const actor = await requireUser(["SUPER_ADMIN", "TENANT_ADMIN", "ADMIN"]);
    const { id } = await params;
    if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid configuration option ID.");
    const db = await getDb();
    const result = await db.collection("appConfigOptions").updateOne({ _id: new ObjectId(id), tenantId: new ObjectId(actor.tenantId) }, { $set: { status: "INACTIVE", updatedAt: new Date(), updatedBy: new ObjectId(actor.id) } });
    if (!result.matchedCount) throw new HttpError(404, "Configuration option not found.");
    await audit({ tenantId: actor.tenantId, actorId: actor.id, action: "DISABLE_CONFIG_OPTION", entityType: "appConfigOption", entityId: id, summary: "Disabled an application configuration option." });
    return NextResponse.json({ success: true });
  } catch (error) { return jsonError(error); }
}
