import { getDb } from "@/lib/db/mongodb";
import { ObjectId } from "mongodb";
import { AuditLog } from "@/lib/db/models";

export async function audit(input: {
  actorId: string;
  tenantId?: string;
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
  metadata?: Record<string, unknown>;
}) {
  const db = await getDb();
  const entry = { ...input, tenantId: input.tenantId ? new ObjectId(input.tenantId) : undefined, actorId: new ObjectId(input.actorId), entityId: input.entityId && ObjectId.isValid(input.entityId) ? new ObjectId(input.entityId) : input.entityId, createdAt: new Date() };
  if (input.tenantId) await AuditLog.create(entry); else await db.collection("auditLogs").insertOne(entry);
}

export async function candidateActivity(candidateId: string, actorId: string, action: string, description: string, tenantId?: string) {
  const db = await getDb();
  await db.collection("candidateActivities").insertOne({
    tenantId: tenantId ? new ObjectId(tenantId) : undefined, candidateId: new ObjectId(candidateId), actorId: new ObjectId(actorId), action, description, createdAt: new Date(),
  });
}
