import { NextResponse } from "next/server";
import { ObjectId, type Document } from "mongodb";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { jsonError } from "@/lib/security/http";
import { getTrainerCandidateJourneyIds } from "@/lib/services/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RecruitmentDashboardFacet extends Document {
  statuses: Array<{
    _id: unknown;
    count: number;
  }>;

  candidateStatuses: Array<{
    _id: ObjectId | string;
    statuses: string[];
  }>;

  programmePipeline: Array<{
    _id: {
      programmeId: ObjectId;
      status: string;
    };
    count: number;
  }>;

  batchPipeline: Array<{
    _id: {
      batchId: ObjectId;
      status: string;
    };
    count: number;
  }>;

  rejectionTrends: Array<{
    _id: string;
    count: number;
  }>;
}

function normalizeStatus(value: unknown) {
  if (value === "INTERVIEW") return "INTERVIEW_IN_PROGRESS";
  if (value === "OFFERED") return "OFFER_RECEIVED";
  return String(value || "APPLIED");
}

export async function GET() {
  try {
    await ensureIndexes();
    const user = await requireUser(["ADMIN", "RECRUITER", "TRAINER"]);
    const db = await getDb();
    const tenantId = new ObjectId(user.tenantId);
    const journeyIds =
      user.role === "TRAINER"
        ? await getTrainerCandidateJourneyIds(user)
        : null;
    if (journeyIds && journeyIds.length === 0) {
      return NextResponse.json(
        {
          metrics: {
            candidates: 0,
            applications: 0,
            placed: 0,
            offersAccepted: 0,
            overdueFollowUps: 0,
            upcomingFollowUps: 0,
          },
          applicationPipeline: [],
          candidateOutcomes: [],
          programmePipeline: [],
          batchPipeline: [],
          rejectionTrends: [],
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const match = {
      tenantId,
      ...(journeyIds ? { candidateJourneyId: { $in: journeyIds } } : {}),
      status: { $ne: "ARCHIVED" },
    };
    const result = await db
      .collection("applications")
      .aggregate<RecruitmentDashboardFacet>([
        { $match: match },
        {
          $lookup: {
            from: "candidateJourneys",
            localField: "candidateJourneyId",
            foreignField: "_id",
            as: "journey",
          },
        },
        { $unwind: { path: "$journey", preserveNullAndEmptyArrays: true } },
        {
          $addFields: {
            effectiveCandidateId: {
              $ifNull: ["$candidateId", "$journey.candidateId"],
            },
            effectiveProgrammeId: {
              $ifNull: ["$programmeId", "$journey.programmeId"],
            },
            effectiveBatchId: {
              $ifNull: ["$journey.batchId", "$batchId"],
            },
          },
        },
        {
          $facet: {
            statuses: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
            candidateStatuses: [
              { $match: { effectiveCandidateId: { $ne: null } } },
              {
                $group: {
                  _id: "$effectiveCandidateId",
                  statuses: { $addToSet: "$status" },
                },
              },
            ],
            programmePipeline: [
              { $match: { effectiveProgrammeId: { $ne: null } } },
              {
                $group: {
                  _id: {
                    programmeId: "$effectiveProgrammeId",
                    status: "$status",
                  },
                  count: { $sum: 1 },
                },
              },
            ],
            batchPipeline: [
              { $match: { effectiveBatchId: { $ne: null } } },
              {
                $group: {
                  _id: { batchId: "$effectiveBatchId", status: "$status" },
                  count: { $sum: 1 },
                },
              },
            ],
            rejectionTrends: [
              { $match: { status: "REJECTED" } },
              {
                $group: {
                  _id: { $ifNull: ["$rejectionReason", "NOT_SPECIFIED"] },
                  count: { $sum: 1 },
                },
              },
              { $sort: { count: -1 } },
            ],
          },
        },
      ])
      .toArray();

    const facet: RecruitmentDashboardFacet = result[0] || {
      statuses: [],
      candidateStatuses: [],
      programmePipeline: [],
      batchPipeline: [],
      rejectionTrends: [],
    };
    const statuses = new Map<string, number>();
    for (const item of facet.statuses || []) {
      const status = normalizeStatus(item._id);
      statuses.set(
        status,
        (statuses.get(status) || 0) + Number(item.count || 0),
      );
    }
    const applicationPipeline = [...statuses.entries()]
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count);

    const candidateOutcomes = new Map<string, number>();
    const terminal = new Set([
      "REJECTED",
      "WITHDRAWN",
      "CLOSED",
      "PLACEMENT_DROPPED",
      "PLACED",
    ]);
    for (const item of facet.candidateStatuses || []) {
      const values = new Set((item.statuses || []).map(normalizeStatus));
      const outcome = values.has("PLACED")
        ? "PLACED"
        : values.has("OFFER_ACCEPTED")
          ? "OFFER_ACCEPTED"
          : [...values].some((status) => !terminal.has(status))
            ? "IN_PROGRESS"
            : "NO_ACTIVE_APPLICATIONS";
      candidateOutcomes.set(outcome, (candidateOutcomes.get(outcome) || 0) + 1);
    }

    const programmeIds = Array.from(
      new Set(
        (facet.programmePipeline || []).map((row) =>
          String(row._id.programmeId),
        ),
      ),
    )
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));

    const batchIds = Array.from(
      new Set(
        (facet.batchPipeline || []).map((row) => String(row._id.batchId)),
      ),
    )
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));
    const now = new Date();
    const [programmes, batches] = await Promise.all([
      programmeIds.length
        ? db
            .collection("programmes")
            .find(
              { tenantId, _id: { $in: programmeIds } },
              { projection: { name: 1, code: 1 } },
            )
            .toArray()
        : Promise.resolve([]),
      batchIds.length
        ? db
            .collection("batches")
            .find(
              { tenantId, _id: { $in: batchIds } },
              { projection: { name: 1, code: 1, programmeId: 1, responsibleTrainerId: 1 } },
            )
            .toArray()
        : Promise.resolve([]),
    ]);
    const programmeById = new Map(
      programmes.map((item) => [
        String(item._id),
        `${item.name || "Programme"}${item.code ? ` (${item.code})` : ""}`,
      ]),
    );
    const batchById = new Map(
      batches.map((item) => [
        String(item._id),
        `${item.name || "Batch"}${item.code ? ` (${item.code})` : ""}`,
      ]),
    );
    const responsibleTrainerIds = [...new Set(batches.map((item) => String(item.responsibleTrainerId || "")))].filter(ObjectId.isValid).map((id) => new ObjectId(id));
    const [responsibleTrainers, batchFollowUpMetrics] = await Promise.all([
      responsibleTrainerIds.length
        ? db.collection("users").find({ tenantId, _id: { $in: responsibleTrainerIds } }, { projection: { name: 1 } }).toArray()
        : Promise.resolve([]),
      batchIds.length
        ? db.collection("recruitmentFollowUps").aggregate<{ _id: ObjectId; overdue: number; upcoming: number }>([
            { $match: { tenantId, batchId: { $in: batchIds }, status: "SCHEDULED" } },
            { $group: { _id: "$batchId", overdue: { $sum: { $cond: [{ $lt: ["$scheduledAt", now] }, 1, 0] } }, upcoming: { $sum: { $cond: [{ $gte: ["$scheduledAt", now] }, 1, 0] } } } },
          ]).toArray()
        : Promise.resolve([]),
    ]);
    const trainerNameById = new Map(responsibleTrainers.map((item) => [String(item._id), String(item.name || "Assigned trainer")]));
    const followUpMetricsByBatchId = new Map(batchFollowUpMetrics.map((item) => [String(item._id), item]));
    const batchMetadataById = new Map(batches.map((item) => [String(item._id), item]));
    const buildPipeline = (
      rows: Array<{
        _id: { programmeId?: ObjectId; batchId?: ObjectId; status: string };
        count: number;
      }>,
      key: "programmeId" | "batchId",
    ) => {
      const groups = new Map<
        string,
        {
          id: string;
          name: string;
          totalApplications: number;
          statuses: Record<string, number>;
        }
      >();
      for (const row of rows) {
        const id = String(row._id[key] || "");
        if (!id) continue;
        const name =
          key === "programmeId" ? programmeById.get(id) : batchById.get(id);
        const entry = groups.get(id) || {
          id,
          name:
            name ||
            (key === "programmeId" ? "Unknown programme" : "Unknown batch"),
          totalApplications: 0,
          statuses: {},
        };
        const status = normalizeStatus(row._id.status);
        entry.statuses[status] =
          (entry.statuses[status] || 0) + Number(row.count || 0);
        entry.totalApplications += Number(row.count || 0);
        groups.set(id, entry);
      }
      return [...groups.values()].sort(
        (a, b) => b.totalApplications - a.totalApplications,
      );
    };

    const followUpBase = {
      tenantId,
      status: "SCHEDULED",
      ...(journeyIds ? { candidateJourneyId: { $in: journeyIds } } : {}),
    };
    const [overdueFollowUps, upcomingFollowUps] = await Promise.all([
      db
        .collection("recruitmentFollowUps")
        .countDocuments({ ...followUpBase, scheduledAt: { $lt: now } }),
      db
        .collection("recruitmentFollowUps")
        .countDocuments({ ...followUpBase, scheduledAt: { $gte: now } }),
    ]);

    return NextResponse.json(
      {
        metrics: {
          candidates: (facet.candidateStatuses || []).length,
          applications: applicationPipeline.reduce(
            (sum, row) => sum + row.count,
            0,
          ),
          placed: candidateOutcomes.get("PLACED") || 0,
          offersAccepted: statuses.get("OFFER_ACCEPTED") || 0,
          overdueFollowUps,
          upcomingFollowUps,
        },
        applicationPipeline,
        candidateOutcomes: [...candidateOutcomes.entries()].map(
          ([outcome, count]) => ({ outcome, count }),
        ),
        programmePipeline: buildPipeline(
          facet.programmePipeline || [],
          "programmeId",
        ),
        batchPipeline: buildPipeline(facet.batchPipeline || [], "batchId").map((row) => {
          const batch = batchMetadataById.get(row.id);
          const trainerId = String(batch?.responsibleTrainerId || "");
          const followUps = followUpMetricsByBatchId.get(row.id);
          return {
            ...row,
            responsibleTrainerName: trainerId ? trainerNameById.get(trainerId) || "Former trainer" : "Unassigned",
            overdueFollowUps: Number(followUps?.overdue || 0),
            upcomingFollowUps: Number(followUps?.upcoming || 0),
          };
        }),
        rejectionTrends: (facet.rejectionTrends || []).map(
          (item: { _id: string; count: number }) => ({
            reason: item._id,
            count: item.count,
          }),
        ),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return jsonError(error);
  }
}
