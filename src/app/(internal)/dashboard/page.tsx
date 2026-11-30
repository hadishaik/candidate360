"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Alert, Skeleton, Tag } from "antd";
import {
  ArrowRight,
  BriefcaseBusiness,
  GraduationCap,
  Layers3,
  UserPlus,
  Users,
  Workflow,
} from "lucide-react";

type DashboardData = {
  metrics: {
    candidates: number;
    activeJourneys: number;
    activeBatches: number;
    placements: number;
    jobReady: number;
  };
  stageDistribution: { stage: string; count: number }[];
  recentCandidates: {
    id: string;
    fullName: string;
    industry: string;
    role: string;
    updatedAt: string;
  }[];
  role: string;
};

const stageLabels: Record<string, string> = {
  REGISTRATION_ASSESSMENT: "Registration & assessment",
  TRAINING_SKILL_DEVELOPMENT: "Training & development",
  JOB_APPLICATIONS_INTERVIEWS: "Applications & interviews",
  OFFER_PLACEMENT: "Offer & placement",
};

const metricMeta = [
  { key: "candidates", label: "Candidates", note: "Candidate records", icon: Users },
  { key: "activeJourneys", label: "Active journeys", note: "Currently in progress", icon: Workflow },
  { key: "activeBatches", label: "Active batches", note: "Current training batches", icon: Layers3 },
  { key: "jobReady", label: "Job ready", note: "Readiness score of 75 or above", icon: GraduationCap },
  { key: "placements", label: "Placed", note: "Candidates who have joined", icon: BriefcaseBusiness },
] as const;

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/dashboard", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to load dashboard.");
        return result as DashboardData;
      })
      .then((result) => {
        if (active) setData(result);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load dashboard.");
      });
    return () => { active = false; };
  }, []);

  const isTrainer = data?.role === "TRAINER";
  const quickActions = isTrainer
    ? [{ href: "/batches", label: "Open batches", icon: Layers3 }, { href: "/training", label: "Record attendance", icon: GraduationCap }, { href: "/candidates", label: "View candidates", icon: Users }]
    : [{ href: "/candidates/new", label: "Add candidate", icon: UserPlus }, { href: "/recruitment", label: "Open recruitment", icon: BriefcaseBusiness }, { href: "/batches", label: "Manage batches", icon: Layers3 }, { href: "/reports", label: "View reports", icon: ArrowRight }];

  return (
    <div className="dashboard-page">
      <div className="page-heading">
        <div>
          <div className="page-eyebrow">WORKSPACE / OVERVIEW</div>
          <h1>Dashboard</h1>
          <p>Current candidate activity, training progress and placement results.</p>
        </div>
        <Tag color="cyan" className="!rounded-md !px-3 !py-1">
          {isTrainer ? "Trainer workspace" : "Admin workspace"}
        </Tag>
      </div>

      {error && <Alert className="mb-4" type="error" showIcon title={error} />}

      <div className="dashboard-quick-actions" aria-label="Quick actions">
        <span className="dashboard-quick-actions-label">Quick actions</span>
        {quickActions.map((action) => {
          const Icon = action.icon;
          return <Link href={action.href} className="dashboard-action" key={action.href}><Icon size={14} />{action.label}</Link>;
        })}
      </div>

      <div className="metric-grid">
        {metricMeta.map((item) => {
          const Icon = item.icon;
          return (
            <div className="surface-card metric-card" key={item.key}>
              <div className="flex items-center justify-between gap-2">
                <div className="metric-label">{item.label}</div>
                <div className="dashboard-metric-icon"><Icon size={16} /></div>
              </div>
              <div className="metric-value">{data ? data.metrics[item.key].toLocaleString() : <Skeleton.Button active size="small" />}</div>
              <div className="metric-note">{item.note}</div>
            </div>
          );
        })}
      </div>

      <div className="dashboard-grid">
        <section className="surface-card">
          <div className="card-head">
            <div><div className="card-title">Candidate progress</div><div className="card-caption">Active candidates by current lifecycle stage</div></div>
            <Link className="flex items-center gap-1 text-xs font-semibold text-[var(--brand)]" href="/candidates">Candidate directory <ArrowRight size={13} /></Link>
          </div>
          <div className="card-body">
            {!data ? <Skeleton active paragraph={{ rows: 5 }} /> : data.stageDistribution.length ? data.stageDistribution.map((item) => {
              const max = Math.max(1, ...data.stageDistribution.map((stage) => stage.count));
              return <div className="stage-row" key={item.stage}>
                <div className="stage-label">{stageLabels[item.stage] || item.stage.replaceAll("_", " ")}</div>
                <div className="stage-track" role="progressbar" aria-label={stageLabels[item.stage] || item.stage} aria-valuemin={0} aria-valuemax={max} aria-valuenow={item.count}><div className="stage-fill" style={{ width: `${(item.count / max) * 100}%` }} /></div>
                <div className="stage-count">{item.count}</div>
              </div>;
            }) : <div className="empty-state">No active journeys yet. Add a candidate to start tracking progress.</div>}
          </div>
        </section>

        <section className="surface-card">
          <div className="card-head">
            <div><div className="card-title">Recently updated</div><div className="card-caption">Latest candidate profile changes</div></div>
            <Link className="flex items-center gap-1 text-xs font-semibold text-[var(--brand)]" href="/candidates">View all <ArrowRight size={13} /></Link>
          </div>
          <div className="card-body">
            {!data ? <Skeleton active paragraph={{ rows: 5 }} /> : data.recentCandidates.length ? data.recentCandidates.map((item) => (
              <Link href={`/candidates/${item.id}`} key={item.id} className="dashboard-candidate-row">
                <div className="user-avatar !h-9 !w-9">{item.fullName.split(" ").map((part) => part[0]).slice(0, 2).join("")}</div>
                <div className="min-w-0 flex-1">
                  <div className="dashboard-candidate-name truncate">{item.fullName}</div>
                  <div className="dashboard-candidate-meta truncate">{item.role}{item.industry ? ` · ${item.industry.replaceAll("_", " ")}` : ""}</div>
                </div>
                <ArrowRight size={14} className="shrink-0 text-slate-400" />
              </Link>
            )) : <div className="empty-state">No candidate updates yet.</div>}
          </div>
        </section>
      </div>
    </div>
  );
}
