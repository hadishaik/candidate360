"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Alert, Button, Select, Skeleton, Table, Tag, message } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ArrowLeft } from "lucide-react";
import type { Role } from "@/lib/authz";

type Batch = { _id: string; name: string; code: string; startDate: string; endDate: string; capacity: number; enrolledCount?: number; mode: string; status: string; responsibleTrainerId?: string; schedule?: string; location?: string };
type Enrollment = { _id: string; candidateId: string; journeyId: string; fullName: string; email?: string; currentStage: string; journeyCompletionPercentage: number; enrolledAt: string };
type CandidateOption = { _id: string; journeyId: string; batchId?: string | null; journeyStatus?: string | null; fullName: string; primaryEmail: string; status: string };

async function fetchAllCandidateOptions(): Promise<CandidateOption[]> {
  const pageSize = 100;
  const firstResponse = await fetch(`/api/resources/candidates?page=1&pageSize=${pageSize}`, { cache: "no-store" });
  const firstData = await firstResponse.json();
  if (!firstResponse.ok) throw new Error(firstData.error || "Unable to load candidate options.");
  const pages = Math.max(1, Math.min(100, Number(firstData.pages) || 1));
  const options = [...((firstData.items || []) as CandidateOption[])];
  for (let page = 2; page <= pages; page += 8) {
    const pageNumbers = Array.from({ length: Math.min(8, pages - page + 1) }, (_, index) => page + index);
    const responses = await Promise.all(pageNumbers.map(async (pageNumber) => {
      const response = await fetch(`/api/resources/candidates?page=${pageNumber}&pageSize=${pageSize}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `Unable to load candidate page ${pageNumber}.`);
      return (data.items || []) as CandidateOption[];
    }));
    options.push(...responses.flat());
  }
  return options;
}

export function BatchDetailContent({ id, role }: { id: string; role: Role }) {
  const [batch, setBatch] = useState<Batch | null>(null); const [enrollments, setEnrollments] = useState<Enrollment[]>([]); const [options, setOptions] = useState<CandidateOption[]>([]); const [selected, setSelected] = useState<string[]>([]); const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [error, setError] = useState(""); const [messageApi, contextHolder] = message.useMessage();
  const fetchBatchData = useCallback(async () => {
    const [batchResponse, enrollmentResponse, candidateOptions] = await Promise.all([
      fetch(`/api/resources/batches/${id}`, { cache: "no-store" }),
      fetch(`/api/batches/${id}/enrollments`, { cache: "no-store" }),
      role === "ADMIN" ? fetchAllCandidateOptions() : Promise.resolve([] as CandidateOption[]),
    ]);
    const [batchData, enrollmentData] = await Promise.all([
      batchResponse.json(), enrollmentResponse.json(),
    ]);
    if (!batchResponse.ok) throw new Error(batchData.error || "Batch not found.");
    if (!enrollmentResponse.ok) throw new Error(enrollmentData.error || "Unable to load batch enrolments.");
    return {
      batch: batchData as Batch,
      enrollments: (enrollmentData.items || []) as Enrollment[],
      options: candidateOptions,
    };
  }, [id, role]);
  const applyBatchData = useCallback((data: Awaited<ReturnType<typeof fetchBatchData>>) => {
    setBatch(data.batch);
    setEnrollments(data.enrollments);
    setOptions(data.options);
    setError("");
  }, []);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      applyBatchData(await fetchBatchData());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load batch.");
    } finally {
      setLoading(false);
    }
  }, [applyBatchData, fetchBatchData]);
  useEffect(() => {
    let active = true;
    fetchBatchData()
      .then((data) => { if (active) applyBatchData(data); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load batch."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [applyBatchData, fetchBatchData]);
  async function enrol() { if (!selected.length) { messageApi.warning("Select at least one candidate."); return; } setSaving(true); try { const res = await fetch(`/api/batches/${id}/enrollments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ candidateJourneyIds: selected }) }); const data = await res.json(); if (!res.ok) throw new Error(data.error || "Unable to enrol candidates."); messageApi.success(`${data.enrolled} candidate(s) enrolled. ${data.skipped ? `${data.skipped} skipped.` : ""}`); setSelected([]); setLoading(true); await load(); } catch (e) { messageApi.error(e instanceof Error ? e.message : "Enrolment failed."); } finally { setSaving(false); } }
  async function endEnrollment(row: Enrollment) { const res = await fetch(`/api/batches/${id}/enrollments?enrollmentId=${row._id}`, { method: "DELETE" }); const data = await res.json(); if (!res.ok) { messageApi.error(data.error || "Unable to end enrolment."); return; } messageApi.success("Enrolment ended. Previous history is preserved."); setLoading(true); await load(); }
  if (loading) return <Skeleton active paragraph={{ rows: 8 }}/>;
  if (error || !batch) return <Alert type="error" showIcon title={error || "Batch not found."} action={<Button href="/batches">Back to batches</Button>}/>;
  const columns: ColumnsType<Enrollment> = [{ title: "Candidate", key: "candidate", render: (_, r) => <div><Link href={`/candidates/${r.candidateId}`} className="text-xs font-semibold text-slate-800">{r.fullName}</Link><div className="text-[10px] text-slate-500">{r.email || "Candidate email hidden for trainer role"}</div></div> }, { title: "Current stage", dataIndex: "currentStage", render: (v) => <Tag color="blue">{String(v).replaceAll("_", " ")}</Tag> }, { title: "Progress", dataIndex: "journeyCompletionPercentage", render: (v) => <span className="text-xs font-semibold">{v || 0}%</span> }, { title: "Enrolled", dataIndex: "enrolledAt", render: (v) => <span className="text-[11px] text-slate-500">{v ? new Date(v).toLocaleDateString() : "—"}</span> }, ...(role === "ADMIN" ? [{ title: "Action", key: "action", render: (_: unknown, r: Enrollment) => <Button danger size="small" onClick={() => void endEnrollment(r)}>End enrolment</Button> }] as ColumnsType<Enrollment> : [])];
  const enrolledJourneyIds = new Set(enrollments.map((item) => item.journeyId));
  const available = options.filter((item) => item.journeyId && item.journeyStatus === "ACTIVE" && !enrolledJourneyIds.has(item.journeyId) && (!item.batchId || item.batchId === id));
  const remainingCapacity = Math.max(0, batch.capacity - (batch.enrolledCount ?? enrollments.length));
  return <>{contextHolder}<div className="page-heading"><div><div className="text-[10px] text-violet-600 font-bold uppercase tracking-[1.5px] mb-2">Batches / Batch details</div><h1>{batch.name}</h1><p>{batch.code} · {batch.mode}</p></div><Button icon={<ArrowLeft size={15}/>} href="/batches">All batches</Button></div>
    <div className="metric-grid" style={{ gridTemplateColumns: "repeat(4,minmax(0,1fr))" }}><div className="surface-card metric-card"><div className="metric-label">Enrolled candidates</div><div className="metric-value">{batch.enrolledCount ?? enrollments.length}</div><div className="metric-note">of {batch.capacity} capacity</div></div><div className="surface-card metric-card"><div className="metric-label">Start date</div><div className="metric-value text-xl">{batch.startDate || "—"}</div><div className="metric-note">Batch commencement</div></div><div className="surface-card metric-card"><div className="metric-label">End date</div><div className="metric-value text-xl">{batch.endDate || "—"}</div><div className="metric-note">Planned completion</div></div><div className="surface-card metric-card"><div className="metric-label">Batch status</div><div className="mt-4"><Tag color={batch.status === "ACTIVE" ? "success" : "processing"}>{batch.status}</Tag></div><div className="metric-note">{batch.schedule || "Schedule not specified"}</div></div></div>
    <section className="surface-card p-4 sm:p-5"><div className="flex items-center justify-between gap-3 mb-4"><div><div className="text-sm font-bold">Batch enrolments</div><div className="text-[11px] text-slate-500 mt-1">Transfers end the previous active enrolment and create a new one; previous history is retained.</div></div></div>
      {role === "ADMIN" && <div className="mb-4 p-3 bg-slate-50 rounded-xl"><div className="text-xs font-semibold mb-2">Add candidates to this batch</div><div className="flex flex-col sm:flex-row gap-2"><Select mode="multiple" maxCount={remainingCapacity} value={selected} onChange={setSelected} className="flex-1" placeholder="Search and select candidate journeys" showSearch optionFilterProp="label" options={available.map((c) => ({ label: `${c.fullName} · ${c.primaryEmail}`, value: c.journeyId }))}/><Button type="primary" loading={saving} disabled={!selected.length || !remainingCapacity} onClick={enrol}>Enrol selected ({selected.length})</Button></div><div className="text-[10px] text-slate-400 mt-2">Only candidates with an active journey and no other active batch are selectable. {remainingCapacity} seat(s) remain. Up to 1,000 candidates can be enrolled in one request; the server rechecks capacity and duplicate active enrolments.</div></div>}
      <Table rowKey="_id" columns={columns} dataSource={enrollments} pagination={{ pageSize: 10 }} scroll={{ x: 700 }}/>
    </section>
  </>;
}
