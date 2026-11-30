"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Row,
  Skeleton,
  Table,
  Tag,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  RefreshCw,
  Users,
  BriefcaseBusiness,
  CalendarClock,
  Award,
} from "lucide-react";

type Pipeline = { status: string; count: number };
type GroupPipeline = {
  id: string;
  name: string;
  totalApplications: number;
  statuses: Record<string, number>;
  responsibleTrainerName?: string;
  overdueFollowUps?: number;
  upcomingFollowUps?: number;
};
type Dashboard = {
  metrics: {
    candidates: number;
    applications: number;
    placed: number;
    offersAccepted: number;
    overdueFollowUps: number;
    upcomingFollowUps: number;
  };
  applicationPipeline: Pipeline[];
  candidateOutcomes: { outcome: string; count: number }[];
  programmePipeline: GroupPipeline[];
  batchPipeline: GroupPipeline[];
  rejectionTrends: { reason: string; count: number }[];
};

const statusLabel = (value: string) =>
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

function Metric({
  title,
  value,
  note,
  icon: Icon,
}: {
  title: string;
  value: number;
  note: string;
  icon: typeof Users;
}) {
  return (
    <Card className="h-full" variant="borderless">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs text-slate-500">{title}</div>
          <div className="text-2xl font-semibold mt-2 tabular-nums">
            {value.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{note}</div>
        </div>
        <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 grid place-items-center">
          <Icon size={17} />
        </div>
      </div>
    </Card>
  );
}

function GroupTable({
  rows,
  label,
  showBatchMetrics = false,
}: {
  rows: GroupPipeline[];
  label: string;
  showBatchMetrics?: boolean;
}) {
  const statuses = [
    "APPLIED",
    "RESUME_SENT",
    "SCREENING",
    "SHORTLISTED",
    "INTERVIEW_SCHEDULED",
    "INTERVIEW_IN_PROGRESS",
    "OFFER_RECEIVED",
    "OFFER_ACCEPTED",
    "REJECTED",
    "WITHDRAWN",
    "ON_HOLD",
    "PLACED",
    "PLACEMENT_DROPPED",
    "CLOSED",
  ];
  const columns: ColumnsType<GroupPipeline> = [
    {
      title: label,
      dataIndex: "name",
      key: "name",
      render: (value) => (
        <span className="font-medium text-slate-700">{value}</span>
      ),
    },
    {
      title: "Applications",
      dataIndex: "totalApplications",
      key: "totalApplications",
      width: 110,
      align: "right",
    },
    ...(showBatchMetrics
      ? [
          {
            title: "Responsible trainer",
            dataIndex: "responsibleTrainerName",
            key: "responsibleTrainerName",
            width: 180,
            render: (value: string | undefined) => (
              <span className="text-xs">{value || "Unassigned"}</span>
            ),
          },
          {
            title: "Overdue follow-ups",
            dataIndex: "overdueFollowUps",
            key: "overdueFollowUps",
            width: 140,
            align: "right" as const,
            render: (value: number | undefined) => (
              <span
                className={
                  value ? "font-semibold text-rose-600" : "text-slate-500"
                }
              >
                {value || 0}
              </span>
            ),
          },
          {
            title: "Upcoming follow-ups",
            dataIndex: "upcomingFollowUps",
            key: "upcomingFollowUps",
            width: 150,
            align: "right" as const,
            render: (value: number | undefined) => value || 0,
          },
        ]
      : []),
    {
      title: "Pipeline distribution",
      key: "pipeline",
      render: (_, row) => {
        const active = statuses.filter((status) => row.statuses[status]);
        return (
          <div className="flex flex-wrap gap-1">
            {active.length ? (
              active.map((status) => (
                <Tag key={status} className="!mr-0">
                  {statusLabel(status)} · {row.statuses[status]}
                </Tag>
              ))
            ) : (
              <span className="text-xs text-slate-400">No applications</span>
            )}
          </div>
        );
      },
    },
  ];
  return (
    <Table<GroupPipeline>
      rowKey="id"
      size="small"
      columns={columns}
      dataSource={rows}
      pagination={{ pageSize: 6, hideOnSinglePage: true }}
      scroll={{ x: showBatchMetrics ? 1120 : 700 }}
      locale={{
        emptyText: (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="No programme or batch applications yet"
          />
        ),
      }}
    />
  );
}

export function RecruitmentDashboard() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/recruitment/dashboard", {
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(
          payload.error || "Unable to load recruitment analytics.",
        );
      setData(payload);
      setError("");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to load recruitment analytics.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    let active = true;
    fetch("/api/recruitment/dashboard", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok)
          throw new Error(
            payload.error || "Unable to load recruitment analytics.",
          );
        return payload as Dashboard;
      })
      .then((payload) => {
        if (active) {
          setData(payload);
          setError("");
        }
      })
      .catch((cause) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : "Unable to load recruitment analytics.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const statusColumns: ColumnsType<Pipeline> = [
    {
      title: "Application stage",
      dataIndex: "status",
      key: "status",
      render: (value) => statusLabel(String(value)),
    },
    {
      title: "Applications",
      dataIndex: "count",
      key: "count",
      align: "right",
      width: 120,
    },
  ];
  const outcomeColumns: ColumnsType<{ outcome: string; count: number }> = [
    {
      title: "Candidate outcome",
      dataIndex: "outcome",
      key: "outcome",
      render: (value) => statusLabel(String(value)),
    },
    {
      title: "Unique candidates",
      dataIndex: "count",
      key: "count",
      align: "right",
      width: 140,
    },
  ];
  const rejectionColumns: ColumnsType<{ reason: string; count: number }> = [
    {
      title: "Rejection reason",
      dataIndex: "reason",
      key: "reason",
      render: (value) => statusLabel(String(value)),
    },
    {
      title: "Applications",
      dataIndex: "count",
      key: "count",
      align: "right",
      width: 110,
    },
  ];

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Recruitment dashboard</h1>
          <p>
            Candidate-level outcomes and application-level pipeline performance,
            independently measured.
          </p>
        </div>
        <Button
          icon={<RefreshCw size={14} />}
          onClick={() => {
            setLoading(true);
            void load();
          }}
          loading={loading}
        >
          Refresh
        </Button>
      </div>
      {error && <Alert className="mb-4" type="error" showIcon title={error} />}
      {loading && !data ? (
        <Skeleton active paragraph={{ rows: 12 }} />
      ) : data ? (
        <div className="space-y-4">
          <Row gutter={[12, 12]}>
            <Col xs={12} xl={6}>
              <Metric
                title="Candidates in recruitment"
                value={data.metrics.candidates}
                note="Distinct people with at least one application"
                icon={Users}
              />
            </Col>
            <Col xs={12} xl={6}>
              <Metric
                title="Applications"
                value={data.metrics.applications}
                note="Every company/role application counted separately"
                icon={BriefcaseBusiness}
              />
            </Col>
            <Col xs={12} xl={6}>
              <Metric
                title="Offers accepted"
                value={data.metrics.offersAccepted}
                note="Accepted offers linked to placement records"
                icon={Award}
              />
            </Col>
            <Col xs={12} xl={6}>
              <Metric
                title="Placed candidates"
                value={data.metrics.placed}
                note="Joining confirmed through placement"
                icon={Users}
              />
            </Col>
          </Row>
          <Row gutter={[12, 12]}>
            <Col xs={12} md={6}>
              <Metric
                title="Overdue follow-ups"
                value={data.metrics.overdueFollowUps}
                note="Scheduled date/time has passed"
                icon={CalendarClock}
              />
            </Col>
            <Col xs={12} md={6}>
              <Metric
                title="Upcoming follow-ups"
                value={data.metrics.upcomingFollowUps}
                note="Future scheduled follow-ups"
                icon={CalendarClock}
              />
            </Col>
          </Row>
          <Row gutter={[12, 12]}>
            <Col xs={24} xl={12}>
              <Card title="Application pipeline" variant="borderless">
                <Table<Pipeline>
                  rowKey="status"
                  size="small"
                  columns={statusColumns}
                  dataSource={data.applicationPipeline}
                  pagination={{ pageSize: 7, hideOnSinglePage: true }}
                  locale={{ emptyText: "No applications recorded yet" }}
                />
              </Card>
            </Col>
            <Col xs={24} xl={12}>
              <Card
                title="Overall candidate outcomes"
                variant="borderless"
                extra={
                  <span className="text-[10px] text-slate-400">
                    One row per distinct candidate
                  </span>
                }
              >
                <Table
                  rowKey="outcome"
                  size="small"
                  columns={outcomeColumns}
                  dataSource={data.candidateOutcomes}
                  pagination={false}
                  locale={{ emptyText: "No candidate outcomes yet" }}
                />
                <div className="text-[11px] text-slate-400 mt-2">
                  A rejection on one application does not reject the candidate.
                  An active or accepted application keeps the candidate’s
                  overall outcome active.
                </div>
              </Card>
            </Col>
          </Row>
          <Row gutter={[12, 12]}>
            <Col xs={24}>
              <Card
                title="Programme-wise application pipeline"
                variant="borderless"
              >
                <GroupTable rows={data.programmePipeline} label="Programme" />
              </Card>
            </Col>
            <Col xs={24}>
              <Card
                title="Batch-wise application pipeline"
                variant="borderless"
              >
                <GroupTable
                  rows={data.batchPipeline}
                  label="Batch"
                  showBatchMetrics
                />
              </Card>
            </Col>
          </Row>
          <Row gutter={[12, 12]}>
            <Col xs={24} lg={12}>
              <Card title="Rejection trends" variant="borderless">
                <Table
                  rowKey="reason"
                  size="small"
                  columns={rejectionColumns}
                  dataSource={data.rejectionTrends}
                  pagination={false}
                  locale={{ emptyText: "No rejection outcomes recorded" }}
                />
              </Card>
            </Col>
          </Row>
        </div>
      ) : null}
    </>
  );
}
