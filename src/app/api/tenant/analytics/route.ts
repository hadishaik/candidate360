import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/db/mongodb";
import { requireUser, requirePermission } from "@/lib/authz";
import { jsonError } from "@/lib/security/http";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const user = await requireUser(); requirePermission(user, "reports:read");
    const db = await getDb(); const tenantId = new ObjectId(user.tenantId);
    const [tenant, stageRows, interviews, interviewerPerformance, timeToHire] = await Promise.all([
      db.collection("tenants").findOne({ _id: tenantId }, { projection: { "configuration.candidateStages": 1 } }),
      db.collection("candidateJourneys").aggregate([{ $match: { tenantId, status: { $ne: "ARCHIVED" } } }, { $group: { _id: "$currentStage", count: { $sum: 1 } } }]).toArray(),
      db.collection("interviews").aggregate([{ $match: { tenantId } }, { $group: { _id: "$status", count: { $sum: 1 } } }]).toArray(),
      db.collection("interviews").aggregate([{ $match: { tenantId, interviewerId: { $exists: true } } }, { $unwind: { path: "$scorecard", preserveNullAndEmptyArrays: false } }, { $group: { _id: "$interviewerId", interviews: { $addToSet: "$_id" }, averageScore: { $avg: "$scorecard.score" }, scorecardItems: { $sum: 1 } } }, { $project: { interviewerId: "$_id", interviews: { $size: "$interviews" }, averageScore: 1, scorecardItems: 1, _id: 0 } }]).toArray(),
      db.collection("placements").aggregate([{ $match: { tenantId, joiningDate: { $type: "date" } } }, { $lookup: { from: "candidateJourneys", let: { journeyId: "$candidateJourneyId" }, pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$journeyId"] }, tenantId } }, { $project: { createdAt: 1 } }], as: "journey" } }, { $unwind: "$journey" }, { $project: { days: { $divide: [{ $subtract: ["$joiningDate", "$journey.createdAt"] }, 86400000] } } }, { $group: { _id: null, averageDays: { $avg: "$days" }, placements: { $sum: 1 } } }]).toArray(),
    ]);
    const stageMap = new Map<string, number>();
    for (const row of stageRows as { _id: unknown; count: number }[]) stageMap.set(String(row._id), Number(row.count));
    const configured = (Array.isArray(tenant?.configuration?.candidateStages) ? tenant.configuration.candidateStages : []) as { key: string; order?: number }[];
    const defaultOrder = ["REGISTRATION_ASSESSMENT", "TRAINING_SKILL_DEVELOPMENT", "JOB_APPLICATIONS_INTERVIEWS", "OFFER_PLACEMENT"];
    const order: string[] = configured.length ? configured.slice().sort((a, b) => Number(a.order || 0) - Number(b.order || 0)).map(x => x.key) : defaultOrder;
    const funnel = order.map((stage: string, index: number) => { const count = Number(stageMap.get(stage) || 0); const previous = index === 0 ? count : Number(stageMap.get(order[index - 1]) || 0); return { stage, candidates: count, conversionRate: index === 0 ? 100 : previous ? Math.round(count / previous * 1000) / 10 : 0, dropOffRate: index === 0 ? 0 : previous ? Math.round((1 - count / previous) * 1000) / 10 : 0 }; });
    return NextResponse.json({ funnel, interviews: interviews.map(i => ({ status: i._id, count: i.count })), interviewerPerformance, timeToHireDays: timeToHire[0]?.averageDays ? Math.round(timeToHire[0].averageDays * 10) / 10 : null, placementsMeasured: timeToHire[0]?.placements || 0 }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
