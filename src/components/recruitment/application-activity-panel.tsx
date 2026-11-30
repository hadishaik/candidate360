"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Skeleton, Tag } from "antd";
import { ArrowLeft, BriefcaseBusiness, Clock3, Video } from "lucide-react";

type Activity = { id: string; action: string; fromStatus?: string | null; toStatus?: string | null; details: string; changes: Record<string, unknown>; createdAt: string; actorName: string };
type FollowUp = { id: string; scheduledAt?: string | null; completedAt?: string | null; status: string; channel?: string; contactPerson?: string; outcome?: string; notes?: string; progressUpdate?: string; ownerName?: string; completedByName?: string; cancelReason?: string };
type Application = { id: string; candidateName: string; companyName: string; roleTitle: string; appliedDate: string; status: string; offeredCtc?: number | null; joiningDate?: string | null; offerNotes?: string; rejectionReason: string; rejectionFeedback: string; withdrawalReason: string; holdReason: string; notes: string };
type Interview = { id: string; roundName: string; scheduledAt?: string | null; status: string; interviewerName: string; feedback: string; outcomeNotes: string; scorecard: { competency?: string; score?: number; maxScore?: number; comments?: string }[]; holdReason?: string; nextFollowUpAt?: string | null };
type Placement = { id: string; companyName: string; designation: string; ctc?: number | null; joiningDate?: string | null; joinedAt?: string | null; status: string; dropReason?: string };

export function ApplicationActivityPanel({ id }: { id: string }) {
  const [application, setApplication] = useState<Application | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch(`/api/recruitment/applications/${encodeURIComponent(id)}/activity`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load application history.");
        if (active) {
          setApplication(data.application);
          setActivities(data.activities || []);
          setFollowUps(data.followUps || []);
          setInterviews(data.interviews || []);
          setPlacement(data.placement || null);
        }
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : "Unable to load application history."); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [id]);
  if (loading) return <Skeleton active paragraph={{ rows: 8 }}/>;
  if (error || !application) return <Alert type="error" showIcon title={error || "Application not found."} action={<Button href="/recruitment">Back to recruitment</Button>}/>;
  return <>
    <div className="page-heading"><div><div className="text-[10px] text-violet-600 font-bold uppercase tracking-[1.5px] mb-2">Recruitment / Applications</div><h1>{application.candidateName}</h1><p>{application.companyName} · {application.roleTitle}</p></div><Button icon={<ArrowLeft size={15}/>} href="/recruitment">Back to recruitment</Button></div>
    <div className="surface-card p-4 sm:p-5 mb-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-xs text-slate-500">Current application status</div><div className="text-lg font-semibold mt-1">{application.status.replaceAll("_", " ")}</div></div><Tag color="blue">Applied {application.appliedDate}</Tag></div>
      {(application.offeredCtc != null || application.joiningDate || application.offerNotes) && <div className="mt-3 rounded-lg bg-slate-50 p-3"><div className="text-xs font-semibold">Offer details</div><div className="text-xs text-slate-600 mt-1">{application.offeredCtc == null ? "CTC not recorded" : `Annual CTC: ${application.offeredCtc.toLocaleString("en-IN")}`} {application.joiningDate ? `· Expected joining: ${new Date(application.joiningDate).toLocaleDateString()}` : ""}</div>{application.offerNotes && <p className="text-xs text-slate-600 mt-1">{application.offerNotes}</p>}</div>}
      {application.rejectionReason && <div className="mt-3"><div className="text-xs font-semibold">Rejection reason · {application.rejectionReason.replaceAll("_", " ")}</div><p className="text-sm text-slate-600 mt-1">{application.rejectionFeedback}</p></div>}
      {application.withdrawalReason && <div className="mt-3"><div className="text-xs font-semibold">Withdrawal reason</div><p className="text-sm text-slate-600 mt-1">{application.withdrawalReason}</p></div>}
      {application.holdReason && <div className="mt-3"><div className="text-xs font-semibold">On-hold reason</div><p className="text-sm text-slate-600 mt-1">{application.holdReason}</p></div>}
      {application.notes && <div className="mt-3"><div className="text-xs font-semibold">Internal notes</div><p className="text-sm text-slate-600 mt-1">{application.notes}</p></div>}
    </div>
    {placement && <section className="surface-card p-4 sm:p-5 mb-4"><div className="flex items-center gap-2 mb-3"><BriefcaseBusiness size={16}/><h2 className="text-sm font-bold">Offer & placement</h2><Tag color={placement.status === "JOINED" ? "success" : placement.status === "DROPPED" ? "error" : "processing"}>{placement.status.replaceAll("_", " ")}</Tag></div><div className="grid grid-cols-2 sm:grid-cols-4 gap-3"><div><div className="text-[10px] text-slate-400">Company</div><div className="text-xs font-semibold mt-1">{placement.companyName}</div></div><div><div className="text-[10px] text-slate-400">Role</div><div className="text-xs font-semibold mt-1">{placement.designation}</div></div><div><div className="text-[10px] text-slate-400">Accepted CTC</div><div className="text-xs font-semibold mt-1">{placement.ctc == null ? "—" : placement.ctc.toLocaleString("en-IN")}</div></div><div><div className="text-[10px] text-slate-400">Expected joining</div><div className="text-xs font-semibold mt-1">{placement.joiningDate ? new Date(placement.joiningDate).toLocaleDateString() : "—"}</div></div></div>{placement.joinedAt && <p className="text-xs text-slate-600 mt-3">Joining confirmed: {new Date(placement.joinedAt).toLocaleString()}</p>}{placement.dropReason && <p className="text-xs text-rose-600 mt-3">Drop reason: {placement.dropReason}</p>}</section>}
    <section className="surface-card p-4 sm:p-5 mb-4"><div className="flex items-center gap-2 mb-4"><Clock3 size={16}/><h2 className="text-sm font-bold">Follow-up history</h2><span className="text-xs text-slate-400">{followUps.length} records</span><Button className="ml-auto" size="small" href="/recruitment">Open follow-up centre</Button></div>{followUps.length ? <div className="space-y-3">{followUps.map((item) => <article key={item.id} className="rounded-lg border border-slate-100 p-3"><div className="flex flex-wrap items-center gap-2"><Tag color={item.status === "COMPLETED" ? "success" : item.status === "CANCELLED" ? "default" : "processing"}>{item.status.replaceAll("_", " ")}</Tag>{item.outcome && <Tag>{item.outcome.replaceAll("_", " ")}</Tag>}<span className="ml-auto text-[10px] text-slate-400">Scheduled {item.scheduledAt ? new Date(item.scheduledAt).toLocaleString() : "—"}</span></div>{item.completedAt && <div className="text-[10px] text-slate-500 mt-2">Completed {new Date(item.completedAt).toLocaleString()} · {item.channel?.replaceAll("_", " ") || "Channel not recorded"}{item.contactPerson ? ` · ${item.contactPerson}` : ""}{item.completedByName ? ` · By ${item.completedByName}` : ""}</div>}<div className="text-[10px] text-slate-400 mt-1">Owner: {item.ownerName || "Unassigned"}</div>{item.progressUpdate && <p className="text-xs text-slate-700 mt-2">Progress: {item.progressUpdate}</p>}{item.notes && <p className="text-xs text-slate-500 mt-1">{item.notes}</p>}{item.cancelReason && <p className="text-xs text-slate-500 mt-1">Cancellation reason: {item.cancelReason}</p>}</article>)}</div> : <div className="text-xs text-slate-500">No structured follow-ups recorded for this application yet.</div>}</section>
    <section className="surface-card p-4 sm:p-5 mb-4"><div className="flex items-center gap-2 mb-4"><Video size={16}/><h2 className="text-sm font-bold">Interview rounds</h2><span className="text-xs text-slate-400">{interviews.length} linked</span></div>{interviews.length ? <div className="space-y-3">{interviews.map((interview) => <article key={interview.id} className="rounded-lg border border-slate-100 p-3"><div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold">{interview.roundName}</span><Tag color={interview.status === "CLEARED" ? "success" : interview.status === "REJECTED" ? "error" : interview.status === "ON_HOLD" ? "warning" : "default"}>{interview.status.replaceAll("_", " ")}</Tag><span className="ml-auto text-[10px] text-slate-400">{interview.scheduledAt ? new Date(interview.scheduledAt).toLocaleString() : "Schedule pending"}</span></div><div className="text-[10px] text-slate-500 mt-2">Interviewer: {interview.interviewerName}</div>{interview.feedback && <p className="text-xs text-slate-600 mt-2">Feedback: {interview.feedback}</p>}{interview.outcomeNotes && <p className="text-xs text-slate-600 mt-1">Outcome: {interview.outcomeNotes}</p>}{interview.holdReason && <p className="text-xs text-amber-700 mt-1">On hold: {interview.holdReason}{interview.nextFollowUpAt ? ` · Follow up ${new Date(interview.nextFollowUpAt).toLocaleString()}` : ""}</p>}{interview.scorecard.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{interview.scorecard.map((score, index) => <Tag key={`${interview.id}-${index}`}>{score.competency || "Score"}: {score.score ?? "—"}/{score.maxScore ?? "—"}</Tag>)}</div>}</article>)}</div> : <div className="text-xs text-slate-500">No interview rounds are linked to this application yet.</div>}</section>
    <section className="surface-card p-4 sm:p-5"><div className="flex items-center gap-2 mb-4"><Clock3 size={16}/><h2 className="text-sm font-bold">Application activity</h2><span className="text-xs text-slate-400">Latest 100 events</span></div>
      {activities.length ? <div className="space-y-3">{activities.map((activity) => <article key={activity.id} className="border-b border-slate-100 pb-3 last:border-0"><div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold">{activity.action.replaceAll("_", " ")}</span>{activity.toStatus && <Tag>{activity.toStatus.replaceAll("_", " ")}</Tag>}<span className="ml-auto text-[10px] text-slate-400">{new Date(activity.createdAt).toLocaleString()}</span></div><p className="text-xs text-slate-600 mt-1">{activity.details}</p><div className="text-[10px] text-slate-400 mt-1">By {activity.actorName}{activity.fromStatus && activity.toStatus ? ` · ${activity.fromStatus} → ${activity.toStatus}` : ""}</div></article>)}</div> : <div className="text-xs text-slate-500">No activity recorded yet.</div>}
    </section>
  </>;
}
