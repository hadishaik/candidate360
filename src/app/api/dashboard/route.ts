import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { getTrainerBatchIds, getTrainerCandidateIds } from "@/lib/services/permissions";
import { jsonError } from "@/lib/security/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureIndexes();
    const user = await requireUser();
    const db = await getDb();
    const tenantId = new ObjectId(user.tenantId);
    const candidates = db.collection("candidates");
    const journeys = db.collection("candidateJourneys");
    const batches = db.collection("batches");
    const [candidateCount, activeJourneys, batchCount, placements, readyCount] = await (async () => {
      if (user.role === "ADMIN") {
        return Promise.all([
          candidates.countDocuments({ tenantId, status: "ACTIVE" }),
          journeys.countDocuments({ tenantId, status: "ACTIVE" }),
          batches.countDocuments({ tenantId, status: { $in: ["ACTIVE", "UPCOMING"] } }),
          db.collection("placements").countDocuments({ tenantId, status: "JOINED" }),
          journeys.countDocuments({ tenantId, status: "ACTIVE", jobReadinessScore: { $gte: 75 } }),
        ]);
      }
      const candidateIds = await getTrainerCandidateIds(user);
      const batchIds = await getTrainerBatchIds(user);
      return Promise.all([
        candidates.countDocuments({ tenantId, _id: { $in: candidateIds }, status: "ACTIVE" }),
        journeys.countDocuments({ tenantId, candidateId: { $in: candidateIds }, status: "ACTIVE" }),
        batches.countDocuments({ tenantId, _id: { $in: batchIds }, status: { $in: ["ACTIVE", "UPCOMING"] } }),
        0,
        journeys.countDocuments({ tenantId, candidateId: { $in: candidateIds }, status: "ACTIVE", jobReadinessScore: { $gte: 75 } }),
      ]);
    })();
    const stagePipeline = user.role === "ADMIN" ? [{ $match: { tenantId, status: "ACTIVE" } }] : [{ $match: { tenantId, status: "ACTIVE", candidateId: { $in: await getTrainerCandidateIds(user) } } }];
    const stageRows = await journeys.aggregate([...stagePipeline, { $group: { _id: "$currentStage", count: { $sum: 1 } } }]).toArray();
    const stageDistribution = stageRows.map((item) => ({ stage: item._id, count: item.count }));
    const recentQuery = user.role === "ADMIN" ? { tenantId } : { tenantId, _id: { $in: await getTrainerCandidateIds(user) } };
    const recent = await candidates.find(recentQuery, { projection: { fullName: 1, desiredIndustry: 1, targetRoles: 1, updatedAt: 1, status: 1 } }).sort({ updatedAt: -1 }).limit(6).toArray();
    return NextResponse.json({
      metrics: { candidates: candidateCount, activeJourneys, activeBatches: batchCount, placements, jobReady: readyCount },
      stageDistribution,
      recentCandidates: recent.map((item) => ({ id: String(item._id), fullName: item.fullName, industry: item.desiredIndustry, role: (item.targetRoles as string[] | undefined)?.[0] || "Not specified", updatedAt: item.updatedAt })),
      role: user.role,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}
