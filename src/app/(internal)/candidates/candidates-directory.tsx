"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Alert, Button, Input, Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { Plus, Search, UserRound } from "lucide-react";
import type { Role } from "@/lib/authz";

type Candidate = { _id: string; fullName: string; primaryEmail: string; primaryPhone: string; secondaryPhone?: string; desiredIndustry: string; targetRoles: string[]; totalExperienceDeclaredYears: number; totalExperienceCalculatedYears: number; currentStage: string; journeyCompletionPercentage: number; status: string };
const stageLabels: Record<string, string> = { REGISTRATION_ASSESSMENT: "Registration & assessment", TRAINING_SKILL_DEVELOPMENT: "Training & development", JOB_APPLICATIONS_INTERVIEWS: "Applications & interviews", OFFER_PLACEMENT: "Offer & placement" };

export function CandidatesDirectory({ role }: { role: Role }) {
  const isRecruiter = role === "ADMIN" || role === "RECRUITER";
  const [rows, setRows] = useState<Candidate[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [search, setSearch] = useState(""); const [page, setPage] = useState(1); const [total, setTotal] = useState(0);
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ page: String(page), pageSize: "20", search });
    fetch(`/api/resources/candidates?${query}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load candidates.");
        return data;
      })
      .then((data) => {
        if (!active) return;
        setRows(data.items || []);
        setTotal(Number(data.total || 0));
        setError("");
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load candidates.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, search]);
  const columns: ColumnsType<Candidate> = [
    { title: "Candidate", key: "candidate", render: (_, record) => <Link href={`/candidates/${record._id}`} className="flex items-center gap-3"><div className="user-avatar !w-9 !h-9">{record.fullName.split(" ").map((v) => v[0]).slice(0,2).join("")}</div><div><div className="text-[12px] font-semibold text-slate-800">{record.fullName}</div><div className="text-[10px] text-slate-500">{record.primaryEmail}</div></div></Link> },
    { title: "Contact", key: "contact", render: (_, r) => <div><div className="text-[11px] text-slate-600">{r.primaryPhone}</div>{r.secondaryPhone && <div className="text-[10px] text-slate-400">Alt: {r.secondaryPhone}</div>}</div> },
    { title: "Career path", key: "career", render: (_, r) => <div><div className="text-[11px] font-semibold">{r.targetRoles?.[0] || "Not specified"}</div><div className="text-[10px] text-slate-500">{r.desiredIndustry?.replace("_", " ")}</div></div> },
    { title: "Experience", key: "exp", render: (_, r) => <div className="text-[11px]">{r.totalExperienceCalculatedYears ?? 0} yrs <span className="text-slate-400">(declared {r.totalExperienceDeclaredYears ?? 0})</span></div> },
    { title: "Journey", key: "journey", render: (_, r) => <div className="min-w-[150px]"><div className="flex justify-between text-[10px] mb-1"><span className="text-slate-600">{stageLabels[r.currentStage] || "Registration"}</span><b>{r.journeyCompletionPercentage || 0}%</b></div><div className="h-1.5 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-violet-500 rounded-full" style={{ width: `${r.journeyCompletionPercentage || 0}%` }}/></div></div> },
    { title: "Status", dataIndex: "status", key: "status", render: (v) => <Tag color={v === "ACTIVE" ? "success" : "default"}>{v}</Tag> },
  ];
  return <>
    {role === "TRAINER" && <Alert className="mb-5" type="info" showIcon title="Candidate registration is managed by Admins" description="Your Trainer account can view candidates who are actively enrolled in your assigned batches. Ask an Admin to register a candidate or assign you to the relevant batch." />}
    <div className="page-heading"><div><div className="text-[10px] text-violet-600 font-bold uppercase tracking-[1.5px] mb-2">People / Candidate directory</div><h1>Candidate management</h1><p>{isRecruiter ? "One profile for every candidate, connected to their programme and journey history." : "View candidates who are actively enrolled in your assigned batches."}</p></div>{isRecruiter && <Button type="primary" icon={<Plus size={16}/>} href="/candidates/new">Register candidate</Button>}</div>
    <div className="surface-card p-4 sm:p-5"><div className="toolbar"><Input className="search-box" allowClear prefix={<Search size={15} className="text-slate-400"/>} placeholder="Search name, email or phone..." value={search} onChange={(e) => { setLoading(true); setSearch(e.target.value); setPage(1); }}/><div className="ml-auto text-xs text-slate-400">{total.toLocaleString()} candidates</div></div>
      {error && <Alert type="error" showIcon className="mb-4" title={error}/>}
      <Table<Candidate>
        rowKey="_id"
        columns={columns}
        dataSource={rows}
        loading={loading}
        scroll={{ x: 900 }}
        pagination={{ current: page, pageSize: 20, total, showSizeChanger: false, onChange: (nextPage) => { setLoading(true); setPage(nextPage); } }}
        locale={{ emptyText: loading ? undefined : <div className="candidate-empty-state"><div className="candidate-empty-icon"><UserRound size={22}/></div><div className="candidate-empty-title">{isRecruiter ? "No candidates yet" : "No candidates in your assigned batches"}</div><div className="candidate-empty-description">{isRecruiter ? "Register your first candidate to start tracking their programme and journey." : "Candidates appear here after an Admin enrols them in an active batch assigned to you."}</div>{isRecruiter && <Button type="primary" icon={<Plus size={14}/>} href="/candidates/new">Register first candidate</Button>}</div> }}
      />
    </div>
  </>;
}
