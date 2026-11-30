"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Select,
  Skeleton,
  Tag,
  message,
} from "antd";
import { ArrowLeft, Copy, Edit3, Link2, ShieldCheck } from "lucide-react";
import type { Role } from "@/lib/authz";
import { CandidateAccessManager } from "@/components/candidates/candidate-access-manager";

type ShareLink = {
  id: string;
  createdAt: string;
  expiresAt?: string | null;
  revokedAt?: string | null;
  includeBatch: boolean;
  viewCount?: number;
  lastViewedAt?: string;
};
type Candidate = {
  _id: string;
  fullName: string;
  programmeName?: string | null;
  primaryEmail: string;
  primaryPhone: string;
  secondaryPhone?: string;
  secondaryEmail?: string;
  emergencyContactName?: string;
  emergencyContactRelationship?: string;
  currentAddress?: string;
  desiredIndustry: string;
  targetRoles: string[];
  keySkills?: string[];
  certifications?: string[];
  totalExperienceDeclaredYears: number;
  totalExperienceCalculatedYears: number;
  currentEmploymentStatus: string;
  currentCompany?: string;
  currentDesignation?: string;
  highestQualification?: string;
  specialization?: string;
  institution?: string;
  yearPassedOut?: number;
  currentCtc?: number;
  expectedCtc?: number;
  pfDisclosure?: string;
  pfUanMasked?: string;
  pfHistoryWarnings?: string[];
  employmentHistory?: {
    companyName: string;
    designation: string;
    startDate: string;
    endDate?: string;
    pfDoj?: string;
    pfDoe?: string;
    pfMemberIdMasked?: string;
    salaryCtc?: number;
  }[];
  currentStage?: string;
  journeyId?: string;
  journeyStatus?: string | null;
  journeyCompletionPercentage?: number;
  journeys?: {
    id: string;
    status: string;
    currentStage: string;
    completion: number;
    createdAt: string;
  }[];
  milestones?: { key: string; title: string; weight: number; status: string }[];
  performanceScore?: number | null;
  jobReadinessScore?: number | null;
};
const defaultStages = [
  {
    key: "REGISTRATION_ASSESSMENT",
    label: "Registration & Initial Assessment",
    order: 0,
  },
  {
    key: "TRAINING_SKILL_DEVELOPMENT",
    label: "Training & Skill Development",
    order: 1,
  },
  {
    key: "JOB_APPLICATIONS_INTERVIEWS",
    label: "Job Applications & Interviews",
    order: 2,
  },
  { key: "OFFER_PLACEMENT", label: "Offer & Placement", order: 3 },
];
const stageLabels: Record<string, string> = Object.fromEntries(
  defaultStages.map((stage) => [stage.key, stage.label]),
);

export function CandidateDetailContent({
  id,
  role,
}: {
  id: string;
  role: Role;
}) {
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [activities, setActivities] = useState<
    { action: string; description: string; createdAt: string }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [journeyOpen, setJourneyOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [newJourneyOpen, setNewJourneyOpen] = useState(false);
  const [stageOptions, setStageOptions] =
    useState<{ key: string; label: string; order: number }[]>(defaultStages);
  const [programmes, setProgrammes] = useState<
    { label: string; value: string }[]
  >([]);
  const [qualificationOptions, setQualificationOptions] = useState<
    { label: string; value: string }[]
  >([]);
  const [specializationOptions, setSpecializationOptions] = useState<
    { label: string; value: string }[]
  >([]);
  const [targetRoleOptions, setTargetRoleOptions] = useState<
    { label: string; value: string }[]
  >([]);
  const [skillOptions, setSkillOptions] = useState<
    { label: string; value: string }[]
  >([]);
  const [certificationOptions, setCertificationOptions] = useState<
    { label: string; value: string }[]
  >([]);
  const [shareLinks, setShareLinks] = useState<ShareLink[]>([]);
  const [saving, setSaving] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [form] = Form.useForm();
  const [journeyForm] = Form.useForm();
  const [newJourneyForm] = Form.useForm();
  const [messageApi, contextHolder] = message.useMessage();
  const fetchCandidateData = useCallback(async () => {
    const response = await fetch(`/api/resources/candidates/${id}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Candidate not found.");
    return data;
  }, [id]);
  const load = useCallback(async () => {
    try {
      const data = await fetchCandidateData();
      setCandidate(data.candidate);
      setActivities(data.activities || []);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load candidate.");
    } finally {
      setLoading(false);
    }
  }, [fetchCandidateData]);
  useEffect(() => {
    let active = true;
    fetchCandidateData()
      .then((data) => {
        if (!active) return;
        setCandidate(data.candidate);
        setActivities(data.activities || []);
        setError("");
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load candidate.");
      })
      .finally(() => { if (active) setLoading(false); });

    fetch("/api/tenant/settings", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        const configured = data.tenant?.configuration?.candidateStages;
        if (active && Array.isArray(configured) && configured.length) {
          setStageOptions(
            configured.slice().sort(
              (a: { order?: number }, b: { order?: number }) =>
                Number(a.order || 0) - Number(b.order || 0),
            ),
          );
        }
      })
      .catch(() => undefined);

    fetch("/api/config-options", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        if (!active) return;
        const activeOptions = (category: string) =>
          (data.items || [])
            .filter((item: { category: string; status: string }) => item.category === category && item.status === "ACTIVE")
            .map((item: { label: string; value: string }) => ({ label: item.label, value: item.value }));
        setQualificationOptions(activeOptions("QUALIFICATION"));
        setSpecializationOptions(activeOptions("SPECIALIZATION"));
        setTargetRoleOptions(activeOptions("TARGET_ROLE"));
        setSkillOptions(activeOptions("KEY_SKILL"));
        setCertificationOptions(activeOptions("CERTIFICATION"));
      })
      .catch(() => undefined);

    return () => { active = false; };
  }, [fetchCandidateData]);
  const edit = () => {
    if (!candidate) return;
    form.setFieldsValue({
      fullName: candidate.fullName,
      primaryEmail: candidate.primaryEmail,
      primaryPhone: candidate.primaryPhone,
      secondaryPhone: candidate.secondaryPhone,
      secondaryEmail: candidate.secondaryEmail,
      emergencyContactName: candidate.emergencyContactName,
      emergencyContactRelationship: candidate.emergencyContactRelationship,
      desiredIndustry: candidate.desiredIndustry,
      targetRoles: candidate.targetRoles || [],
      keySkills: candidate.keySkills || [],
      certifications: candidate.certifications || [],
      currentCtc: candidate.currentCtc,
      expectedCtc: candidate.expectedCtc,
      totalExperienceDeclaredYears: candidate.totalExperienceDeclaredYears,
      highestQualification: candidate.highestQualification,
      specialization: candidate.specialization,
      institution: candidate.institution,
      yearPassedOut: candidate.yearPassedOut,
    });
    setEditOpen(true);
  };
  const save = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const response = await fetch(`/api/resources/candidates/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Update failed.");
      messageApi.success("Candidate profile updated.");
      setEditOpen(false);
      await load();
    } catch (e) {
      if (e instanceof Error && e.message) messageApi.error(e.message);
    } finally {
      setSaving(false);
    }
  };
  const stageLabel = (key: string) =>
    stageOptions.find((stage) => stage.key === key)?.label ||
    stageLabels[key] ||
    key.replaceAll("_", " ");
  const openJourney = () => {
    if (!candidate) return;
    journeyForm.setFieldsValue({
      currentStage: candidate.currentStage || "REGISTRATION_ASSESSMENT",
      performanceScore: candidate.performanceScore,
      jobReadinessScore: candidate.jobReadinessScore,
      status: "ACTIVE",
      milestones: candidate.milestones || [],
    });
    setJourneyOpen(true);
  };
  const openNewJourney = async () => {
    setNewJourneyOpen(true);
    try {
      const response = await fetch(
        "/api/resources/programmes?page=1&pageSize=100",
        { cache: "no-store" },
      );
      const data = await response.json();
      if (response.ok)
        setProgrammes(
          (data.items || [])
            .filter((item: { status?: string }) => item.status === "ACTIVE")
            .map((item: { _id: string; name: string; code: string }) => ({
              label: `${item.name} (${item.code})`,
              value: item._id,
            })),
        );
    } catch {
      setProgrammes([]);
    }
  };
  const createNewJourney = async (values: { programmeId?: string }) => {
    setSaving(true);
    try {
      const response = await fetch(`/api/candidates/${id}/journeys`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to start a new journey.");
      messageApi.success("New candidate journey started.");
      setNewJourneyOpen(false);
      newJourneyForm.resetFields();
      await load();
    } catch (e) {
      messageApi.error(
        e instanceof Error ? e.message : "Unable to start a new journey.",
      );
    } finally {
      setSaving(false);
    }
  };
  const saveJourney = async () => {
    try {
      const values = await journeyForm.validateFields();
      if (!candidate?.journeyId) return;
      setSaving(true);
      const response = await fetch(`/api/journeys/${candidate.journeyId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to update journey.");
      messageApi.success("Journey progress updated.");
      setJourneyOpen(false);
      await load();
    } catch (e) {
      if (e instanceof Error && e.message) messageApi.error(e.message);
    } finally {
      setSaving(false);
    }
  };
  const openShare = async () => {
    setShareUrl("");
    setShareOpen(true);
    if (!candidate?.journeyId) return;
    try {
      const response = await fetch(
        `/api/share-links?candidateJourneyId=${candidate.journeyId}`,
        { cache: "no-store" },
      );
      const data = await response.json();
      if (response.ok) setShareLinks(data.items || []);
    } catch {
      setShareLinks([]);
    }
  };
  const revokeShare = async (linkId: string) => {
    try {
      const response = await fetch(`/api/share-links/${linkId}`, {
        method: "DELETE",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to revoke link.");
      setShareLinks((items) =>
        items.map((item) =>
          item.id === linkId
            ? { ...item, revokedAt: new Date().toISOString() }
            : item,
        ),
      );
      messageApi.success("Share link revoked.");
    } catch (e) {
      messageApi.error(
        e instanceof Error ? e.message : "Unable to revoke link.",
      );
    }
  };
  const createShare = async (values: {
    expiryDays?: number;
    includeBatch?: boolean;
    password?: string;
  }) => {
    if (!candidate?.journeyId) return;
    setSaving(true);
    try {
      const response = await fetch("/api/share-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          candidateJourneyId: candidate.journeyId,
          ...values,
        }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Could not create share link.");
      setShareUrl(data.url);
      messageApi.success("Private candidate progress link created.");
      const linksResponse = await fetch(
        `/api/share-links?candidateJourneyId=${candidate.journeyId}`,
        { cache: "no-store" },
      );
      const linksData = await linksResponse.json();
      if (linksResponse.ok) setShareLinks(linksData.items || []);
    } catch (e) {
      messageApi.error(
        e instanceof Error ? e.message : "Could not create link.",
      );
    } finally {
      setSaving(false);
    }
  };
  if (loading) return <Skeleton active paragraph={{ rows: 9 }} />;
  if (error || !candidate)
    return (
      <Alert
        type="error"
        showIcon
        title={error || "Candidate not found."}
        action={<Button href="/candidates">Back to directory</Button>}
      />
    );
  const details = [
    ["Primary email", candidate.primaryEmail],
    ["Primary phone", candidate.primaryPhone],
    ["Secondary phone", candidate.secondaryPhone],
    ["Secondary email", candidate.secondaryEmail],
    ["Emergency contact", candidate.emergencyContactName],
    ["Relationship", candidate.emergencyContactRelationship],
    ["Current address", candidate.currentAddress],
    [
      "Employment status",
      candidate.currentEmploymentStatus?.replaceAll("_", " "),
    ],
    ["Current company", candidate.currentCompany],
    ["Current designation", candidate.currentDesignation],
    ["Highest qualification", candidate.highestQualification],
    ["Specialisation", candidate.specialization],
    ["Institution", candidate.institution],
    ["Year passed out", candidate.yearPassedOut],
    ["Target programme", candidate.programmeName],
    [
      "Declared experience",
      `${candidate.totalExperienceDeclaredYears ?? 0} years`,
    ],
    [
      "Calculated experience",
      `${candidate.totalExperienceCalculatedYears ?? 0} years`,
    ],
  ];
  return (
    <>
      {contextHolder}
      <div className="page-heading">
        <div>
          <div className="text-[10px] text-violet-600 font-bold uppercase tracking-[1.5px] mb-2">
            Candidates / Profile
          </div>
          <h1>{candidate.fullName}</h1>
          <p>Candidate profile, lifecycle progress and recorded milestones.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button icon={<ArrowLeft size={15} />} href="/candidates">
            Directory
          </Button>
          {role === "ADMIN" || role === "RECRUITER" ? (
            candidate.journeyStatus === "ACTIVE" && candidate.journeyId ? (
              <Button onClick={openJourney}>Update journey</Button>
            ) : role === "ADMIN" ? (
              <Button onClick={openNewJourney}>Start new journey</Button>
            ) : null
          ) : null}
          {role === "ADMIN" && (
            <>
              <CandidateAccessManager candidateId={id} candidateName={candidate.fullName} />
              <Button icon={<Edit3 size={15} />} onClick={edit}>
                Edit profile
              </Button>
              {candidate.journeyId && (
                <Button
                  type="primary"
                  icon={<Link2 size={15} />}
                  onClick={openShare}
                >
                  Share progress
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,.7fr)] gap-4 mb-4">
        <section className="surface-card p-5">
          <div className="flex items-start gap-4">
            <div className="user-avatar !w-14 !h-14 !text-lg">
              {candidate.fullName
                .split(" ")
                .map((v) => v[0])
                .slice(0, 2)
                .join("")}
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold m-0">{candidate.fullName}</h2>
                <Tag color="success">ACTIVE</Tag>
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {candidate.targetRoles?.join(" · ") || "No target roles added"}{" "}
                · {candidate.desiredIndustry?.replace("_", " ")}
              </div>
              <div className="flex gap-2 flex-wrap mt-3">
                {(candidate.keySkills || []).slice(0, 8).map((skill) => (
                  <Tag key={skill} className="!rounded-full">
                    {skill}
                  </Tag>
                ))}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 mt-6">
            <div className="detail-item">
              <div className="detail-label">Journey completion</div>
              <div className="detail-value text-xl">
                {candidate.journeyCompletionPercentage || 0}%
              </div>
            </div>
            <div className="detail-item">
              <div className="detail-label">Performance score</div>
              <div className="detail-value text-xl">
                {candidate.performanceScore == null
                  ? "Not assessed"
                  : `${candidate.performanceScore}/100`}
              </div>
            </div>
            <div className="detail-item">
              <div className="detail-label">Job readiness</div>
              <div className="detail-value text-xl">
                {candidate.jobReadinessScore == null
                  ? "Not assessed"
                  : `${candidate.jobReadinessScore}/100`}
              </div>
            </div>
          </div>
        </section>
        <section className="surface-card p-5">
          <div className="text-sm font-bold">Current journey stage</div>
          <div className="text-xs text-slate-500 mt-1">
            Tenant-configured candidate lifecycle
          </div>
          <div className="mt-5">
            {stageOptions.map((stage, index) => {
              const activeIndex = stageOptions.findIndex(
                (item) =>
                  item.key === (candidate.currentStage || stageOptions[0]?.key),
              );
              return (
                <div
                  className="flex gap-3 items-start mb-4 last:mb-0"
                  key={stage.key}
                >
                  <div
                    className={`w-6 h-6 shrink-0 rounded-full grid place-items-center text-[10px] font-bold ${index < activeIndex ? "bg-teal-100 text-teal-700" : index === activeIndex ? "bg-violet-100 text-violet-700 ring-2 ring-violet-100" : "bg-slate-100 text-slate-400"}`}
                  >
                    {index < activeIndex ? "✓" : index + 1}
                  </div>
                  <div>
                    <div
                      className={`text-xs font-semibold ${index === activeIndex ? "text-violet-700" : "text-slate-600"}`}
                    >
                      {stage.label}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1">
                      {index < activeIndex
                        ? "Completed"
                        : index === activeIndex
                          ? "In progress"
                          : "Upcoming"}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,.7fr)] gap-4">
        <section className="surface-card p-5">
          <div className="text-sm font-bold mb-4">Candidate details</div>
          <div className="detail-grid">
            {details.map(([label, value]) => (
              <div className="detail-item" key={label}>
                <div className="detail-label">{label}</div>
                <div className="detail-value">{value || "—"}</div>
              </div>
            ))}
          </div>
          {(role === "ADMIN" || role === "RECRUITER") && (candidate.employmentHistory?.length ?? 0) > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-100">
              <div className="text-sm font-bold mb-3">Employment & PF service history</div>
              {(candidate.pfHistoryWarnings?.length ?? 0) > 0 && (
                <Alert
                  className="mb-3"
                  type="warning"
                  showIcon
                  title="PF service history needs verification"
                  description={<ul className="list-disc pl-4">{candidate.pfHistoryWarnings?.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
                />
              )}
              <div className="space-y-3">
                {candidate.employmentHistory?.map((record, index) => (
                  <div className="rounded-lg border border-slate-100 p-3" key={`${record.companyName}-${index}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div><div className="text-xs font-semibold">{record.companyName}</div><div className="text-[11px] text-slate-500 mt-1">{record.designation}</div></div>
                      <div className="text-[10px] text-slate-500">Employment: {record.startDate || "—"} – {record.endDate || "Present"}</div>
                    </div>
                    <div className="grid grid-cols-2 gap-3 mt-3">
                      <div className="detail-item"><div className="detail-label">PF DOJ</div><div className="detail-value">{record.pfDoj || "—"}</div></div>
                      <div className="detail-item"><div className="detail-label">PF DOE</div><div className="detail-value">{record.pfDoe || "—"}</div></div>
                      {role === "ADMIN" && <div className="detail-item col-span-2"><div className="detail-label">PF Member ID</div><div className="detail-value">{record.pfMemberIdMasked || "Not supplied"}</div></div>}
                    </div>
                    {role === "ADMIN" && record.salaryCtc != null && <div className="text-[10px] text-slate-500 mt-2">Last drawn CTC: {record.salaryCtc.toLocaleString("en-IN")}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {role === "ADMIN" && (
            <div className="mt-5 pt-4 border-t border-slate-100">
              <div className="text-sm font-bold mb-3">
                Restricted information · Admin only
              </div>
              <div className="detail-grid">
                <div className="detail-item">
                  <div className="detail-label">Current CTC</div>
                  <div className="detail-value">
                    {candidate.currentCtc ?? "—"}
                  </div>
                </div>
                <div className="detail-item">
                  <div className="detail-label">Expected CTC</div>
                  <div className="detail-value">
                    {candidate.expectedCtc ?? "—"}
                  </div>
                </div>
                <div className="detail-item">
                  <div className="detail-label">PF disclosure</div>
                  <div className="detail-value">
                    {candidate.pfDisclosure || "—"}
                  </div>
                </div>
                <div className="detail-item">
                  <div className="detail-label">UAN</div>
                  <div className="detail-value">
                    {candidate.pfUanMasked || "Not supplied"}
                  </div>
                </div>
              </div>
              <div className="text-[10px] text-slate-400 mt-3 flex gap-2 items-center">
                <ShieldCheck size={13} /> PF identifiers are encrypted at rest
                and masked in this view.
              </div>
            </div>
          )}
        </section>
        {role === "ADMIN" && (
          <section className="surface-card p-5">
            <div className="text-sm font-bold mb-3">Journey history</div>
            {candidate.journeys?.length ? (
              <div className="space-y-3">
                {candidate.journeys.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 justify-between border-b border-slate-100 pb-3 last:border-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">
                        {stageLabel(item.currentStage)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {item.createdAt
                          ? new Date(item.createdAt).toLocaleDateString()
                          : "—"}{" "}
                        · {item.completion}% complete
                      </div>
                    </div>
                    <Tag
                      color={
                        item.status === "ACTIVE"
                          ? "success"
                          : item.status === "COMPLETED"
                            ? "blue"
                            : "default"
                      }
                    >
                      {item.status.replaceAll("_", " ")}
                    </Tag>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-400">
                No journey history yet.
              </div>
            )}
          </section>
        )}
        <section className="surface-card p-5">
          <div className="text-sm font-bold mb-4">Journey milestones</div>
          {candidate.milestones?.length ? (
            candidate.milestones.map((item) => (
              <div
                className="flex items-start gap-2 py-2 border-b border-slate-100 last:border-0"
                key={item.key}
              >
                <div
                  className={`mt-0.5 w-4 h-4 rounded-full grid place-items-center text-[9px] ${item.status === "COMPLETED" ? "bg-teal-100 text-teal-700" : "bg-slate-100 text-slate-400"}`}
                >
                  {item.status === "COMPLETED" ? "✓" : "•"}
                </div>
                <div className="flex-1">
                  <div className="text-[11px] font-medium">{item.title}</div>
                  <div className="text-[10px] text-slate-400">
                    Weight {item.weight}%
                  </div>
                </div>
                <Tag
                  color={
                    item.status === "COMPLETED"
                      ? "success"
                      : item.status === "WAIVED" ||
                          item.status === "NOT_APPLICABLE"
                        ? "default"
                        : "warning"
                  }
                >
                  {item.status.replaceAll("_", " ")}
                </Tag>
              </div>
            ))
          ) : (
            <div className="empty-state">No milestones available.</div>
          )}
          <div className="mt-5 pt-4 border-t border-slate-100">
            <div className="text-sm font-bold mb-3">Recent activity</div>
            {activities.length ? (
              activities.slice(0, 8).map((item, index) => (
                <div
                  key={index}
                  className="py-2 border-b border-slate-100 last:border-0"
                >
                  <div className="text-[11px] font-semibold">
                    {item.action.replaceAll("_", " ")}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {item.description}
                  </div>
                </div>
              ))
            ) : (
              <div className="text-[11px] text-slate-400">
                Activity history is visible to administrators.
              </div>
            )}
          </div>
        </section>
      </div>
      <Modal
        title="Update candidate journey"
        open={journeyOpen}
        onCancel={() => setJourneyOpen(false)}
        onOk={saveJourney}
        confirmLoading={saving}
        okText="Save journey"
        width={760}
        destroyOnHidden
      >
        <p className="text-xs text-slate-500 mb-4">
          Journey completion, performance and job readiness are separate
          measures. Not assessed is kept as empty, not treated as zero.
        </p>
        <Form form={journeyForm} layout="vertical" className="pt-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <Form.Item name="currentStage" label="Current lifecycle stage">
              <Select
                options={stageOptions.map((stage) => ({
                  label: stage.label,
                  value: stage.key,
                }))}
              />
            </Form.Item>
            <Form.Item name="status" label="Journey status">
              <Select
                options={[
                  { label: "Active", value: "ACTIVE" },
                  { label: "On hold", value: "ON_HOLD" },
                  { label: "Completed", value: "COMPLETED" },
                  { label: "Withdrawn", value: "WITHDRAWN" },
                ]}
              />
            </Form.Item>
            <Form.Item
              name="performanceScore"
              label="Performance score (0–100)"
            >
              <InputNumber
                className="w-full"
                min={0}
                max={100}
                placeholder="Leave empty until assessed"
              />
            </Form.Item>
            <Form.Item
              name="jobReadinessScore"
              label="Job readiness score (0–100)"
            >
              <InputNumber
                className="w-full"
                min={0}
                max={100}
                placeholder="Leave empty until assessed"
              />
            </Form.Item>
          </div>
          <div className="text-xs font-bold mb-3">
            Journey milestones and weights
          </div>
          <Form.List name="milestones">
            {(items) => (
              <div className="space-y-2">
                {items.map((field) => (
                  <div
                    key={field.key}
                    className="grid grid-cols-[minmax(0,1fr)_80px_160px] gap-2 items-center p-2 rounded-lg bg-slate-50"
                  >
                    <Form.Item
                      {...field}
                      name={[field.name, "title"]}
                      className="!mb-0"
                    >
                      <Input size="small" />
                    </Form.Item>
                    <Form.Item
                      {...field}
                      name={[field.name, "weight"]}
                      className="!mb-0"
                    >
                      <InputNumber
                        size="small"
                        min={0}
                        max={100}
                        className="w-full"
                      />
                    </Form.Item>
                    <Form.Item
                      {...field}
                      name={[field.name, "status"]}
                      className="!mb-0"
                    >
                      <Select
                        size="small"
                        options={[
                          { label: "Pending", value: "PENDING" },
                          { label: "Completed", value: "COMPLETED" },
                          { label: "Waived", value: "WAIVED" },
                          { label: "Not applicable", value: "NOT_APPLICABLE" },
                        ]}
                      />
                    </Form.Item>
                  </div>
                ))}
              </div>
            )}
          </Form.List>
          <div className="text-[10px] text-slate-400 mt-3">
            The completion percentage is recalculated from completed applicable
            milestone weights. Waived and not-applicable milestones are
            excluded.
          </div>
        </Form>
      </Modal>
      <Modal
        title="Start a new candidate journey"
        open={newJourneyOpen}
        onCancel={() => setNewJourneyOpen(false)}
        footer={null}
        destroyOnHidden
      >
        <p className="text-xs text-slate-500 mb-4">
          A candidate can have one active journey at a time. Previous journey
          records remain available in the history.
        </p>
        <Form
          form={newJourneyForm}
          layout="vertical"
          onFinish={createNewJourney}
        >
          <Form.Item name="programmeId" label="Programme (optional)">
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Choose a programme"
              options={programmes}
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={saving}>
            Create journey
          </Button>
        </Form>
      </Modal>
      <Modal
        title="Edit candidate profile"
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        onOk={save}
        confirmLoading={saving}
        okText="Save changes"
        width={680}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" className="pt-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <Form.Item
              name="fullName"
              label="Full name"
              rules={[{ required: true, min: 2 }]}
            >
              <Input />
            </Form.Item>
            <Form.Item
              name="primaryEmail"
              label="Primary email"
              rules={[{ required: true, type: "email" }]}
            >
              <Input />
            </Form.Item>
            <Form.Item
              name="primaryPhone"
              label="Primary phone"
              rules={[{ required: true, min: 7 }]}
            >
              <Input />
            </Form.Item>
            <Form.Item name="secondaryPhone" label="Secondary phone">
              <Input />
            </Form.Item>
            <Form.Item
              name="secondaryEmail"
              label="Secondary email"
              rules={[{ type: "email" }]}
            >
              <Input />
            </Form.Item>
            <Form.Item
              name="emergencyContactName"
              label="Emergency contact name"
            >
              <Input />
            </Form.Item>
            <Form.Item name="emergencyContactRelationship" label="Relationship">
              <Input />
            </Form.Item>
            <Form.Item
              name="highestQualification"
              label="Highest qualification"
            >
              <Select
                showSearch
                optionFilterProp="label"
                options={qualificationOptions}
              />
            </Form.Item>
            <Form.Item name="specialization" label="Specialisation">
              <Select
                showSearch
                allowClear
                optionFilterProp="label"
                options={specializationOptions}
              />
            </Form.Item>
            <Form.Item name="institution" label="University / institution">
              <Input />
            </Form.Item>
            <Form.Item name="yearPassedOut" label="Year passed out">
              <InputNumber className="w-full" min={1950} max={2100} />
            </Form.Item>
            <Form.Item name="desiredIndustry" label="Desired industry">
              <Select
                options={[
                  { label: "IT", value: "IT" },
                  { label: "Non-IT", value: "NON_IT" },
                  { label: "Semi-IT", value: "SEMI_IT" },
                ]}
              />
            </Form.Item>
            <Form.Item name="targetRoles" label="Target roles">
              <Select
                mode="multiple"
                showSearch
                optionFilterProp="label"
                options={targetRoleOptions}
              />
            </Form.Item>
            <Form.Item name="keySkills" label="Key skills">
              <Select
                mode="multiple"
                showSearch
                optionFilterProp="label"
                options={skillOptions}
              />
            </Form.Item>
            <Form.Item
              name="certifications"
              label="Additional certificates"
              className="sm:col-span-2"
            >
              <Select
                mode="multiple"
                showSearch
                optionFilterProp="label"
                options={certificationOptions}
              />
            </Form.Item>
            <Form.Item
              name="totalExperienceDeclaredYears"
              label="Declared experience"
            >
              <InputNumber className="w-full" min={0} />
            </Form.Item>
            <Form.Item name="currentCtc" label="Current CTC">
              <InputNumber className="w-full" min={0} />
            </Form.Item>
            <Form.Item name="expectedCtc" label="Expected CTC">
              <InputNumber className="w-full" min={0} />
            </Form.Item>
          </div>
        </Form>
      </Modal>
      <Modal
        title="Candidate progress sharing"
        open={shareOpen}
        onCancel={() => setShareOpen(false)}
        footer={null}
        destroyOnHidden
      >
        <p className="text-xs text-slate-500">
          This link displays the candidate&apos;s career progress, training
          attendance, assessment results and trainer remarks. Anyone holding the
          link can view these details. Add password protection when appropriate.
          Do not enter sensitive or internal-only information in attendance
          remarks. Creating a new link automatically revokes the previous active
          link.
        </p>
        <Form
          layout="vertical"
          onFinish={createShare}
          initialValues={{ expiryDays: 30, includeBatch: false }}
        >
          <Form.Item name="expiryDays" label="Link expiry">
            <Select
              options={[
                { label: "7 days", value: 7 },
                { label: "30 days", value: 30 },
                { label: "90 days", value: 90 },
                { label: "No expiry", value: null },
              ]}
              allowClear
            />
          </Form.Item>
          <Form.Item
            name="password"
            label="Optional password protection"
            rules={[{ min: 8, message: "Use at least 8 characters." }]}
          >
            <Input.Password placeholder="Leave blank for an unprotected view-only link" />
          </Form.Item>
          <Form.Item name="includeBatch" label="Candidate-facing batch details">
            <Radio.Group
              options={[
                { label: "Hide batch and trainer", value: false },
                { label: "Show batch and trainer", value: true },
              ]}
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={saving}>
            Generate share link
          </Button>
        </Form>
        {shareUrl && (
          <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-100">
            <div className="text-[10px] font-bold text-teal-700 mb-2">
              PRIVATE LINK CREATED · COPY NOW
            </div>
            <div className="text-xs break-all mb-3">{shareUrl}</div>
            <Button
              block
              icon={<Copy size={14} />}
              onClick={() => {
                void navigator.clipboard.writeText(shareUrl);
                messageApi.success("Link copied.");
              }}
            >
              Copy link
            </Button>
          </div>
        )}
        <div className="mt-5 border-t border-slate-100 pt-4">
          <div className="text-xs font-bold mb-3">Link history</div>
          {shareLinks.length ? (
            <div className="space-y-2">
              {shareLinks.map((link) => {
                const expired = Boolean(
                  link.expiresAt && new Date(link.expiresAt) <= new Date(),
                );
                const active = !link.revokedAt && !expired;
                return (
                  <div
                    key={link.id}
                    className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold">
                        Created {new Date(link.createdAt).toLocaleString()}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {link.expiresAt
                          ? `Expires ${new Date(link.expiresAt).toLocaleDateString()}`
                          : "No expiry"}{" "}
                        ·{" "}
                        {link.includeBatch
                          ? "Batch details shown"
                          : "Batch details hidden"}{" "}
                        · {link.viewCount || 0} views
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Tag
                        color={
                          active ? "success" : expired ? "warning" : "default"
                        }
                      >
                        {active ? "Active" : expired ? "Expired" : "Revoked"}
                      </Tag>
                      {active && (
                        <Button
                          size="small"
                          danger
                          onClick={() => void revokeShare(link.id)}
                        >
                          Revoke
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-[11px] text-slate-400">
              No share links created for this journey.
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
