"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Alert, Button, Checkbox, Form, Input, Modal, Select, Segmented, Skeleton, Table, Tag, message } from "antd";
import type { ColumnsType } from "antd/es/table";
import { Download, Plus, RefreshCw } from "lucide-react";

type FollowUp = {
  id: string; applicationId: string; candidateId: string; candidateName: string;
  batchId?: string; batchName?: string; batchCode?: string; responsibleTrainerName?: string;
  companyName: string; roleTitle: string; applicationStatus: string; scheduledAt: string;
  completedAt?: string | null; status: "SCHEDULED" | "COMPLETED" | "CANCELLED";
  channel?: string; contactPerson?: string; outcome?: string; notes?: string;
  progressUpdate?: string; ownerName: string;
};
type Bucket = "overdue" | "upcoming" | "completed" | "cancelled" | "all";
type Option = { label: string; value: string };
type ApplicationOption = Option & { batchId?: string };
type BatchOption = Option & { responsibleTrainerId?: string; responsibleTrainerName?: string };

const channelOptions = [
  { label: "Phone call", value: "CALL" }, { label: "Email", value: "EMAIL" },
  { label: "WhatsApp", value: "WHATSAPP" }, { label: "Meeting", value: "MEETING" },
  { label: "Recruitment portal", value: "PORTAL" }, { label: "Other", value: "OTHER" },
];
const progressStageOptions = [
  { label: "Resume sent", value: "RESUME_SENT" },
  { label: "Screening", value: "SCREENING" },
  { label: "Shortlisted", value: "SHORTLISTED" },
  { label: "On hold", value: "ON_HOLD" },
  { label: "Offer received", value: "OFFER_RECEIVED" },
  { label: "Rejected", value: "REJECTED" },
  { label: "Withdrawn", value: "WITHDRAWN" },
];
const outcomeOptions = [
  { label: "No response", value: "NO_RESPONSE" }, { label: "In progress", value: "IN_PROGRESS" },
  { label: "Resume requested", value: "RESUME_REQUESTED" }, { label: "Shortlisted", value: "SHORTLISTED" },
  { label: "Interview update", value: "INTERVIEW_UPDATE" }, { label: "On hold", value: "ON_HOLD" },
  { label: "Offer update", value: "OFFER_UPDATE" }, { label: "Rejected", value: "REJECTED" },
  { label: "Other", value: "OTHER" },
];

function toLocalDateTimeValue(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

async function fetchAllResourceItems(path: string, label: string): Promise<Record<string, unknown>[]> {
  const buildUrl = (page: number) => `${path}${path.includes("?") ? "&" : "?"}page=${page}&pageSize=100`;
  const firstResponse = await fetch(buildUrl(1), { cache: "no-store" });
  const firstData = await firstResponse.json();
  if (!firstResponse.ok) throw new Error(firstData.error || `Unable to load ${label}.`);
  const totalPages = Math.max(1, Number(firstData.pages || 1));
  if (totalPages > 100) {
    throw new Error(`${label} contains more than 10,000 records. Narrow the selection or archive closed records before scheduling a batch follow-up.`);
  }
  const remainingPages = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) => index + 2).map(async (page) => {
      const response = await fetch(buildUrl(page), { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `Unable to load ${label} page ${page}.`);
      return (data.items || []) as Record<string, unknown>[];
    }),
  );
  return [
    ...((firstData.items || []) as Record<string, unknown>[]),
    ...remainingPages.flat(),
  ];
}

export function FollowUpTracker({ role }: { role: "ADMIN" | "RECRUITER" | "TRAINER" }) {
  const [bucket, setBucket] = useState<Bucket>("overdue");
  const [items, setItems] = useState<FollowUp[]>([]);
  const [applicationOptions, setApplicationOptions] = useState<ApplicationOption[]>([]);
  const [batchOptions, setBatchOptions] = useState<BatchOption[]>([]);
  const [batchFilter, setBatchFilter] = useState("");
  const [ownerOptions, setOwnerOptions] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [ownerFilter, setOwnerFilter] = useState("");
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [completeTarget, setCompleteTarget] = useState<FollowUp | null>(null);
  const [saving, setSaving] = useState(false);
  const [currentTime, setCurrentTime] = useState<number | null>(null);
  const [messageApi, contextHolder] = message.useMessage();
  const [scheduleForm] = Form.useForm();
  const [completeForm] = Form.useForm();

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ bucket, page: "1", pageSize: "10000" });
      if (search.trim()) params.set("search", search.trim());
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      if (ownerFilter) params.set("ownerId", ownerFilter);
      if (batchFilter) params.set("batchId", batchFilter);
      const response = await fetch(`/api/recruitment/follow-ups?${params}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load follow-ups.");
      setItems(data.items || []); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load follow-ups."); }
    finally { setLoading(false); }
  }, [bucket, search, fromDate, toDate, ownerFilter, batchFilter]);

  const fetchFollowUpOptions = useCallback(async () => {
    const [applications, batches, ownersResponse] = await Promise.all([
      fetchAllResourceItems("/api/resources/applications", "applications"),
      fetchAllResourceItems("/api/resources/batches", "batches"),
      role === "TRAINER" ? Promise.resolve({ items: [] }) : fetch("/api/recruitment/users", { cache: "no-store" }).then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load team members.");
        return data;
      }),
    ]);
    const batchById = new Map(batches.map((batch) => [String(batch._id), batch]));
    const ownerRows = (ownersResponse.items || []) as Record<string, unknown>[];
    const ownerNameById = new Map(ownerRows.map((row) => [String(row._id), String(row.name || "Assigned trainer")]));
    const activeApplications = applications.filter((row) => !["REJECTED", "WITHDRAWN", "CLOSED", "OFFER_ACCEPTED", "PLACED", "PLACEMENT_DROPPED"].includes(String(row.status)));
    return {
      batches: batches.map((batch) => ({
        label: `${String(batch.name || "Batch")} · ${String(batch.code || "")}`,
        value: String(batch._id),
        responsibleTrainerId: batch.responsibleTrainerId ? String(batch.responsibleTrainerId) : undefined,
        responsibleTrainerName: batch.responsibleTrainerId
          ? ownerNameById.get(String(batch.responsibleTrainerId)) || "Assigned trainer"
          : "No trainer assigned",
      })) as BatchOption[],
      applications: activeApplications.map((row) => {
        const batch = batchById.get(String(row.batchId || ""));
        const batchLabel = batch ? `${String(batch.name || "Batch")} · ${String(batch.code || "")}` : "Unassigned batch";
        return {
          label: `${row.candidateName || "Candidate"} · ${row.companyName || "Company"} · ${row.roleTitle || "Role"} · ${batchLabel} (${String(row.status || "APPLIED").replaceAll("_", " ")})`,
          value: String(row._id),
          batchId: row.batchId ? String(row.batchId) : "",
        };
      }) as ApplicationOption[],
      owners: ((ownersResponse.items || []) as Record<string, unknown>[]).map((row) => ({
        label: `${row.name} · ${String(row.role || "").replaceAll("_", " ")}`,
        value: String(row._id),
      })) as Option[],
    };
  }, [role]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ bucket, page: "1", pageSize: "10000" });
    if (search.trim()) params.set("search", search.trim());
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    if (ownerFilter) params.set("ownerId", ownerFilter);
    if (batchFilter) params.set("batchId", batchFilter);
    fetch(`/api/recruitment/follow-ups?${params}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load follow-ups.");
        return data;
      })
      .then((data) => { if (active) { setItems(data.items || []); setError(""); } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load follow-ups."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [bucket, search, fromDate, toDate, ownerFilter, batchFilter]);
  useEffect(() => {
    const updateCurrentTime = () => setCurrentTime(Date.now());
    const initialTimer = window.setTimeout(updateCurrentTime, 0);
    const refreshTimer = window.setInterval(updateCurrentTime, 60_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(refreshTimer);
    };
  }, []);
  useEffect(() => {
    let active = true;
    fetchFollowUpOptions()
      .then((options) => {
        if (!active) return;
        setBatchOptions(options.batches);
        setApplicationOptions(options.applications);
        setOwnerOptions(options.owners);
        setError("");
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load follow-up options.");
      })
      .finally(() => { if (active) setOptionsLoading(false); });
    return () => { active = false; };
  }, [fetchFollowUpOptions]);

  async function scheduleFollowUp() {
    try {
      const values = await scheduleForm.validateFields();
      setSaving(true);
      const payload = { ...values, scheduledAt: new Date(values.scheduledAt).toISOString(), applicationIds: values.applicationIds || [] };
      delete (payload as Record<string, unknown>).applicationId;
      const response = await fetch("/api/recruitment/follow-ups", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to schedule follow-up.");
      messageApi.success(`${data.createdCount || 0} follow-up(s) scheduled for ${data.batchName || "the selected batch"}.${data.skippedExistingCount ? ` ${data.skippedExistingCount} application(s) already had an open follow-up and were skipped.` : ""}`);
      setScheduleOpen(false); scheduleForm.resetFields(); await load();
    } catch (cause) { if (cause instanceof Error && cause.message) messageApi.error(cause.message); }
    finally { setSaving(false); }
  }

  async function completeFollowUp() {
    if (!completeTarget) return;
    try {
      const values = await completeForm.validateFields();
      setSaving(true);
      const payload = {
        action: "COMPLETE",
        ...values,
        ...(values.nextFollowUpAt ? { nextFollowUpAt: new Date(values.nextFollowUpAt).toISOString() } : {}),
      };
      const response = await fetch(`/api/recruitment/follow-ups/${encodeURIComponent(completeTarget.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to complete follow-up.");
      const progressMessage = data.applicationStatus ? ` Application stage: ${String(data.applicationStatus).replaceAll("_", " ")}.` : "";
      messageApi.success(`${data.nextFollowUpId ? "Follow-up completed. The next follow-up has been scheduled." : "Follow-up completed and saved to history."}${progressMessage}`);
      setCompleteTarget(null); completeForm.resetFields(); await load();
    } catch (cause) { if (cause instanceof Error && cause.message) messageApi.error(cause.message); }
    finally { setSaving(false); }
  }

  async function cancelFollowUp(row: FollowUp) {
    try {
      const response = await fetch(`/api/recruitment/follow-ups/${encodeURIComponent(row.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "CANCEL", reason: "Cancelled from the follow-up tracker." }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to cancel follow-up.");
      messageApi.success("Follow-up cancelled. The record remains in history."); await load();
    } catch (cause) { messageApi.error(cause instanceof Error ? cause.message : "Unable to cancel follow-up."); }
  }

  async function downloadReport(format: "xlsx" | "csv") {
    try {
      const params = new URLSearchParams({ format, bucket });
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      if (ownerFilter) params.set("ownerId", ownerFilter);
      if (batchFilter) params.set("batchId", batchFilter);
      if (search.trim()) params.set("search", search.trim());
      const response = await fetch(`/api/exports/recruitment/follow-ups?${params}`, { cache: "no-store" });
      if (!response.ok) { const data = await response.json(); throw new Error(data.error || "Report export failed."); }
      const blob = await response.blob(); const url = URL.createObjectURL(blob); const anchor = document.createElement("a");
      const filename = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] || `yi-candidate360-follow-ups.${format}`;
      anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
      messageApi.success(`${format.toUpperCase()} follow-up report downloaded.`);
    } catch (cause) { messageApi.error(cause instanceof Error ? cause.message : "Report export failed."); }
  }

  const columns: ColumnsType<FollowUp> = [
    { title: "Candidate", dataIndex: "candidateName", render: (_, row) => <Link className="text-xs font-semibold" href={`/candidates/${row.candidateId}`}>{row.candidateName}</Link> },
    { title: "Batch / trainer", render: (_, row) => <div><div className="text-xs font-semibold">{row.batchName || "Unassigned batch"}{row.batchCode ? ` · ${row.batchCode}` : ""}</div><div className="text-[11px] text-slate-500">{row.responsibleTrainerName || "No trainer assigned"}</div></div> },
    { title: "Employer / role", render: (_, row) => <div><div className="text-xs font-semibold">{row.companyName}</div><div className="text-[11px] text-slate-500">{row.roleTitle}</div></div> },
    { title: "Application stage", dataIndex: "applicationStatus", render: (value) => <Tag color="blue">{String(value).replaceAll("_", " ")}</Tag> },
    { title: "Scheduled", dataIndex: "scheduledAt", render: (value) => <span className="text-xs">{new Date(value).toLocaleString()}</span> },
    { title: "Follow-up", dataIndex: "status", render: (value) => <Tag color={value === "COMPLETED" ? "success" : value === "CANCELLED" ? "default" : "processing"}>{String(value).replaceAll("_", " ")}</Tag> },
    { title: "Outcome", dataIndex: "outcome", render: (value) => <span className="text-xs">{value ? String(value).replaceAll("_", " ") : "—"}</span> },
    { title: "Owner", dataIndex: "ownerName", render: (value) => <span className="text-xs">{value || "Unassigned"}</span> },
    { title: "Action", fixed: "right", render: (_, row) => <div className="flex gap-1">{row.status === "SCHEDULED" && <><Button size="small" type="primary" onClick={() => { setCompleteTarget(row); completeForm.setFieldsValue({ channel: "CALL", outcome: "IN_PROGRESS", completedAt: toLocalDateTimeValue(new Date()) }); }}>Log update</Button><Button size="small" onClick={() => void cancelFollowUp(row)}>Cancel</Button></>}{row.status !== "SCHEDULED" && <Button size="small" href={`/recruitment/applications/${row.applicationId}`}>View history</Button>}</div> },
  ];

  const scheduledCount = items.filter((item) => item.status === "SCHEDULED").length;
  const completedCount = items.filter((item) => item.status === "COMPLETED").length;
  const overdueCount = currentTime === null ? 0 : items.filter((item) => item.status === "SCHEDULED" && new Date(item.scheduledAt).getTime() < currentTime).length;

  return <>
    {contextHolder}
    <div className="page-heading"><div><div className="text-[10px] text-violet-600 font-bold uppercase tracking-[1.5px] mb-2">Recruitment operations</div><h1>Follow-up command centre</h1><p>Manage employer touchpoints, preserve communication history and track the next action for every application.</p></div><div className="flex flex-wrap gap-2"><Button icon={<Download size={14}/>} onClick={() => void downloadReport("xlsx")}>Excel report</Button><Button onClick={() => void downloadReport("csv")}>CSV</Button><Button type="primary" icon={<Plus size={14}/>} onClick={() => { scheduleForm.resetFields(); scheduleForm.setFieldsValue({ batchId: batchFilter || undefined, scheduledAt: toLocalDateTimeValue(new Date(Date.now() + 60 * 60 * 1000)) }); setScheduleOpen(true); }}>Schedule batch follow-up</Button></div></div>
    {error && <Alert type="error" showIcon title={error} className="mb-3"/>}
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
      <div className="surface-card p-4"><div className="text-[10px] uppercase tracking-wide text-slate-500">Open in this view</div><div className="text-2xl font-semibold mt-1">{scheduledCount}</div><div className="text-[11px] text-slate-400 mt-1">Scheduled follow-ups</div></div>
      <div className="surface-card p-4"><div className="text-[10px] uppercase tracking-wide text-slate-500">Overdue in this view</div><div className="text-2xl font-semibold mt-1">{overdueCount}</div><div className="text-[11px] text-slate-400 mt-1">Require attention</div></div>
      <div className="surface-card p-4"><div className="text-[10px] uppercase tracking-wide text-slate-500">Completed in this view</div><div className="text-2xl font-semibold mt-1">{completedCount}</div><div className="text-[11px] text-slate-400 mt-1">Saved communication events</div></div>
    </div>
    <div className="surface-card p-4 sm:p-5">
      <div className="flex flex-col gap-3 mb-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3"><Segmented value={bucket} onChange={(value) => { setLoading(true); setBucket(value as Bucket); }} options={[{ label: "Overdue", value: "overdue" }, { label: "Upcoming", value: "upcoming" }, { label: "Completed", value: "completed" }, { label: "Cancelled", value: "cancelled" }, { label: "All", value: "all" }]}/><div className="flex gap-2"><Input.Search allowClear placeholder="Search candidate, employer, owner..." value={search} onChange={(event) => { setLoading(true); setSearch(event.target.value); }} className="w-64"/><Button icon={<RefreshCw size={14}/>} onClick={() => void load()}>Refresh</Button></div></div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2"><div><div className="text-[10px] text-slate-500 mb-1">Batch / cohort</div><Select allowClear showSearch optionFilterProp="label" className="w-full" placeholder="All batches" value={batchFilter || undefined} onChange={(value) => { setLoading(true); setBatchFilter(value || ""); }} options={batchOptions}/></div><div><div className="text-[10px] text-slate-500 mb-1">From date</div><Input type="date" value={fromDate} onChange={(event) => { setLoading(true); setFromDate(event.target.value); }}/></div><div><div className="text-[10px] text-slate-500 mb-1">To date</div><Input type="date" value={toDate} onChange={(event) => { setLoading(true); setToDate(event.target.value); }}/></div><div><div className="text-[10px] text-slate-500 mb-1">Assigned owner</div><Select allowClear showSearch optionFilterProp="label" className="w-full" placeholder="All owners" value={ownerFilter || undefined} onChange={(value) => { setLoading(true); setOwnerFilter(value || ""); }} options={ownerOptions}/></div></div>
      </div>
      {loading ? <Skeleton active/> : <Table<FollowUp> rowKey="id" columns={columns} dataSource={items} pagination={{ pageSize: 20, showSizeChanger: true }} scroll={{ x: 1450 }} locale={{ emptyText: "No follow-up records in this view." }}/>}
    </div>
    <Modal title="Schedule employer follow-up" open={scheduleOpen} onCancel={() => setScheduleOpen(false)} onOk={() => void scheduleFollowUp()} confirmLoading={saving} okText="Schedule" destroyOnHidden>
      <Form form={scheduleForm} layout="vertical" className="pt-3">
        <Form.Item name="batchId" label="Batch / cohort" rules={[{ required: true, message: "Select a batch." }]}><Select allowClear showSearch optionFilterProp="label" loading={optionsLoading} options={batchOptions} placeholder="Select one batch to work through the cohort" onChange={(value) => { const batch = batchOptions.find((item) => item.value === value); scheduleForm.setFieldsValue({ applicationIds: [], ownerId: role === "TRAINER" ? undefined : batch?.responsibleTrainerId }); }}/></Form.Item>
        <Form.Item noStyle shouldUpdate={(previous, current) => previous.batchId !== current.batchId || previous.applicationIds !== current.applicationIds}>
          {({ getFieldValue, setFieldsValue }) => {
            const selectedBatchId = String(getFieldValue("batchId") || "");
            const batchApplications = applicationOptions.filter((item) => selectedBatchId && item.batchId === selectedBatchId);
            const selectedIds = (getFieldValue("applicationIds") || []) as string[];
            const allSelected = batchApplications.length > 0 && batchApplications.every((item) => selectedIds.includes(item.value));
            const selectedBatch = batchOptions.find((item) => item.value === selectedBatchId);
            return <>
              {selectedBatch && <Alert className="mb-3" type="info" showIcon title={`Responsible trainer: ${selectedBatch.responsibleTrainerName || "Not assigned"}`} description={selectedBatch.responsibleTrainerId ? "The responsible trainer is preselected as the default follow-up owner. You can reassign the work to another active team member." : "No trainer is assigned to this batch. The person scheduling the follow-up will be the default owner unless you select another active team member."}/> }
              {selectedBatchId && <div className="mb-2"><Checkbox checked={allSelected} disabled={optionsLoading || batchApplications.length === 0 || batchApplications.length > 1000} onChange={(event) => setFieldsValue({ applicationIds: event.target.checked ? batchApplications.map((item) => item.value) : [] })}>Select all active applications in this batch ({batchApplications.length})</Checkbox>{batchApplications.length > 1000 && <div className="text-xs text-amber-700 mt-1">This batch has more than 1,000 active applications. Select a smaller group to schedule safely.</div>}</div>}
              <Form.Item name="applicationIds" label="Candidates / applications" rules={[{ required: true, message: "Select at least one application." }]} extra="Select one or more active applications in this batch, or select the whole cohort (up to 1,000 applications per scheduled group). Each application keeps its own employer-specific follow-up history."><Select mode="multiple" maxTagCount="responsive" showSearch optionFilterProp="label" loading={optionsLoading} options={batchApplications} disabled={!selectedBatchId} maxCount={1000} placeholder="Select a batch first, then search its active applications"/></Form.Item>
            </>;
          }}
        </Form.Item>
        <Form.Item name="scheduledAt" label="Follow-up date and time" rules={[{ required: true, message: "Choose a date and time." }]}><Input type="datetime-local"/></Form.Item>
        {role !== "TRAINER" && <Form.Item name="ownerId" label="Assigned owner"><Select allowClear showSearch optionFilterProp="label" loading={optionsLoading} options={ownerOptions} placeholder="Defaults to the batch's responsible trainer"/></Form.Item>}
        <Form.Item name="notes" label="Context / agenda"><Input.TextArea rows={3} maxLength={3000} showCount placeholder="What needs to be checked with the employer?"/></Form.Item>
      </Form>
    </Modal>
    <Modal title={`Complete follow-up · ${completeTarget?.candidateName || ""}`} open={Boolean(completeTarget)} onCancel={() => setCompleteTarget(null)} onOk={() => void completeFollowUp()} confirmLoading={saving} okText="Save follow-up" width={650} destroyOnHidden>
      <Form form={completeForm} layout="vertical" className="pt-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
          <Form.Item name="channel" label="Communication channel" rules={[{ required: true }]}><Select options={channelOptions}/></Form.Item>
          <Form.Item name="outcome" label="Outcome" rules={[{ required: true }]}><Select options={outcomeOptions}/></Form.Item>
        </div>
        <Form.Item name="contactPerson" label="Contact person / HR"><Input maxLength={160} placeholder="Name or designation"/></Form.Item>
        <Form.Item name="nextApplicationStatus" label="Update application progress (optional)" extra="Choose a stage only when confirmed by the employer. Interview rounds, offer acceptance and placement remain in their dedicated workflows."><Select allowClear options={progressStageOptions} placeholder="Keep current application stage" onChange={(value) => { if (["REJECTED", "WITHDRAWN"].includes(value)) completeForm.setFieldsValue({ nextFollowUpAt: undefined, nextOwnerId: undefined }); }}/></Form.Item>
        <Form.Item noStyle shouldUpdate={(previous, current) => previous.nextApplicationStatus !== current.nextApplicationStatus}>
          {({ getFieldValue }) => {
            const stage = getFieldValue("nextApplicationStatus");
            if (stage === "REJECTED") return <><Form.Item name="rejectionReason" label="Employer rejection reason" rules={[{ required: true, message: "Select a rejection reason." }]}><Select options={[{ label: "Skills mismatch", value: "SKILLS_MISMATCH" }, { label: "Experience mismatch", value: "EXPERIENCE_MISMATCH" }, { label: "Communication", value: "COMMUNICATION" }, { label: "Salary mismatch", value: "SALARY_MISMATCH" }, { label: "Role filled", value: "ROLE_FILLED" }, { label: "Other", value: "OTHER" }]}/></Form.Item><Form.Item name="rejectionFeedback" label="Employer rejection feedback" rules={[{ required: true, whitespace: true, message: "Record the employer's feedback." }]}><Input.TextArea rows={2} maxLength={2000}/></Form.Item></>;
            if (stage === "ON_HOLD") return <Form.Item name="holdReason" label="On-hold reason" rules={[{ required: true, whitespace: true }]}><Input.TextArea rows={2} maxLength={1000}/></Form.Item>;
            if (stage === "WITHDRAWN") return <Form.Item name="withdrawalReason" label="Withdrawal reason" rules={[{ required: true, whitespace: true }]}><Input.TextArea rows={2} maxLength={1000}/></Form.Item>;
            return null;
          }}
        </Form.Item>
        <Form.Item name="progressUpdate" label="Employer progress update"><Input.TextArea rows={2} maxLength={2000} showCount placeholder="Example: Resume reviewed; hiring manager feedback is pending."/></Form.Item>
        <Form.Item name="notes" label="Communication notes"><Input.TextArea rows={3} maxLength={3000} showCount placeholder="Record the discussion, response and agreed action."/></Form.Item>
        <div className="rounded-lg border border-slate-200 p-3 mb-3"><div className="text-xs font-semibold mb-2">Next action (optional)</div><Form.Item name="nextFollowUpAt" label="Schedule next follow-up" className="!mb-3"><Input type="datetime-local"/></Form.Item><Form.Item name="nextOwnerId" label="Next follow-up owner" className="!mb-0"><Select allowClear showSearch optionFilterProp="label" loading={optionsLoading} options={ownerOptions} placeholder="Keep current owner"/></Form.Item></div>
      </Form>
    </Modal>
  </>;
}
