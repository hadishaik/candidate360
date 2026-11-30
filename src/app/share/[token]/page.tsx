import type { Metadata } from "next";
import { getPublicCandidateProgress } from "@/lib/services/shares";
import { SharePasswordGate } from "@/components/share/share-password-gate";
import { formatShareDate } from "@/lib/utils/date";


export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Candidate progress | YI Candidate360",
  robots: { index: false, follow: false, noarchive: true },
};

export default async function CandidateSharePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const data = await getPublicCandidateProgress(token);
  if (data && "passwordRequired" in data && data.passwordRequired)
    return <SharePasswordGate token={token} />;
  if (!data)
    return (
      <main className="min-h-screen grid place-items-center p-6">
        <div className="surface-card max-w-lg w-full p-8 text-center">
          <div className="brand-mark mx-auto mb-4">YI</div>
          <h1 className="text-xl font-bold">
            This progress link is unavailable
          </h1>
          <p className="text-sm text-slate-500 mt-2">
            The link may have expired, been revoked or be invalid. Contact the
            YI Consultations team for a new link.
          </p>
        </div>
      </main>
    );
  return (
    <main
      className="min-h-screen px-4 py-10 sm:px-6"
      style={{
        background: `linear-gradient(180deg,${data.branding?.primaryColor || "#f1efff"}22 0,#f5f7fc 330px)`,
      }}
    >
      <div className="max-w-4xl mx-auto">
        <header className="flex items-center justify-between mb-9">
          <div className="brand" style={{ padding: 0 }}>
            <div
              className="brand-mark"
              style={
                data.branding?.logoUrl
                  ? {
                      backgroundImage: `url("${data.branding.logoUrl}")`,
                      backgroundSize: "cover",
                      backgroundPosition: "center",
                    }
                  : undefined
              }
            >
              {data.branding?.logoUrl ? "" : "YI"}
            </div>
            <div>
              <div className="brand-name">{data.tenantName}</div>
              <div className="brand-sub" style={{ color: "#737b91" }}>
                Candidate progress portal
              </div>
            </div>
          </div>
          <span className="status-pill status-green">
            Private progress view
          </span>
        </header>
        <section className="surface-card p-6 sm:p-8 mb-5">
          <div className="text-[10px] font-bold uppercase tracking-[1.5px] text-violet-600">
            Your career journey
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mt-2">
            Hello, {data.candidateName}
          </h1>
          <p className="text-sm text-slate-500 mt-2">
            Your progress toward {data.targetRole} in{" "}
            {String(data.desiredIndustry).replaceAll("_", " ")}.
          </p>
          {data.programmeName && (
            <div className="text-xs text-slate-500 mt-2">
              Programme: <b className="text-slate-700">{data.programmeName}</b>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_180px] gap-6 items-center mt-8">
            <div>
              <div className="flex justify-between text-xs mb-2">
                <span className="font-semibold">
                  Overall journey completion
                </span>
                <b>{data.completion}%</b>
              </div>
              <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-400"
                  style={{ width: `${data.completion}%` }}
                />
              </div>
              <div className="text-[11px] text-slate-400 mt-3">
                Last updated{" "}
                {data.updatedAt
                  ? new Date(data.updatedAt).toLocaleDateString()
                  : "recently"}
              </div>
            </div>
            <div className="rounded-2xl p-4 bg-violet-50">
              <div className="text-[10px] text-violet-600 font-bold uppercase">
                Current status
              </div>
              <div className="text-sm font-bold text-violet-950 mt-2">
                {String(data.status).replaceAll("_", " ")}
              </div>
              <div className="text-[10px] text-violet-600 mt-1">
                {data.currentStage}
              </div>
            </div>
          </div>
        </section>
        <section className="surface-card p-6 sm:p-8">
          <div className="text-sm font-bold">Your four-stage journey</div>
          <div className="text-xs text-slate-500 mt-1">
            Follow your progress from registration through placement.
          </div>
          <div className="mt-7 space-y-5">
            {data.stages.map((stage, index) => (
              <div key={stage.key} className="flex gap-4">
                <div
                  className={`w-9 h-9 shrink-0 rounded-full grid place-items-center text-xs font-bold ${stage.status === "COMPLETED" ? "bg-teal-100 text-teal-700" : stage.status === "IN_PROGRESS" ? "bg-violet-100 text-violet-700 ring-4 ring-violet-50" : "bg-slate-100 text-slate-400"}`}
                >
                  {stage.status === "COMPLETED" ? "✓" : index + 1}
                </div>
                <div className="flex-1 border-b border-slate-100 pb-5">
                  <div className="flex justify-between gap-3">
                    <div className="text-sm font-semibold">{stage.title}</div>
                    <span
                      className={`status-pill ${stage.status === "COMPLETED" ? "status-green" : stage.status === "IN_PROGRESS" ? "status-blue" : "status-gray"}`}
                    >
                      {stage.status.replaceAll("_", " ")}
                    </span>
                  </div>
                  {stage.status === "IN_PROGRESS" && (
                    <div className="text-xs text-slate-500 mt-2">
                      Your current focus area. Your team will update this as you
                      progress.
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
          {data.batch && (
            <div className="mt-5 p-4 rounded-xl bg-slate-50">
              <div className="text-[10px] text-slate-400 uppercase tracking-wide">
                Training allocation
              </div>
              <div className="text-sm font-semibold mt-1">
                {data.batch.name || "Assigned batch"}
              </div>
              {data.batch.trainerName && (
                <div className="text-xs text-slate-500 mt-1">
                  Trainer: {data.batch.trainerName}
                </div>
              )}
            </div>
          )}

          {data.attendanceHistory.length > 0 && (
            <div className="mt-6 border-t border-slate-100 pt-5">
              <div className="text-sm font-bold">
                Training attendance & trainer remarks
              </div>

              <p className="text-xs text-slate-500 mt-1">
                Review your attendance and feedback recorded by your trainer for
                each training session.
              </p>

              <div className="mt-4 space-y-3">
                {data.attendanceHistory.map((entry) => {
                  const statusClass =
                    entry.status === "PRESENT"
                      ? "status-green"
                      : entry.status === "LATE"
                        ? "status-amber"
                        : entry.status === "ABSENT"
                          ? "status-red"
                          : "status-gray";

                  return (
                    <article
                      key={entry.sessionId}
                      className="rounded-xl border border-slate-100 bg-slate-50 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold">
                            {entry.sessionTitle}
                          </div>

                          {entry.topic && (
                            <div className="text-xs text-slate-500 mt-1">
                              {entry.topic}
                            </div>
                          )}

                          <div className="text-[11px] text-slate-400 mt-2">
                            {formatShareDate(entry.sessionDate)}

                            {entry.startTime && ` · ${entry.startTime}`}

                            {entry.endTime && ` – ${entry.endTime}`}
                          </div>
                        </div>

                        <span className={`status-pill ${statusClass}`}>
                          {entry.status.replaceAll("_", " ")}
                        </span>
                      </div>

                      <div className="mt-4 rounded-lg bg-white border border-slate-100 p-3">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          Trainer remarks
                        </div>

                        <p className="text-xs text-slate-700 mt-2 whitespace-pre-wrap">
                          {entry.remarks ||
                            "No trainer remarks were added for this session."}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {data.assessmentScores?.length > 0 && (
            <div className="mt-6 border-t border-slate-100 pt-5">
              <div className="text-sm font-bold mb-3">Assessment results</div>
              <div className="grid sm:grid-cols-2 gap-3">
                {data.assessmentScores.map((score, index) => (
                  <div
                    key={`${score.title}-${index}`}
                    className="rounded-xl bg-slate-50 p-4"
                  >
                    <div className="text-xs font-semibold">{score.title}</div>
                    <div className="text-lg font-bold mt-2">
                      {score.score}{" "}
                      <span className="text-xs font-normal text-slate-400">
                        / {score.maxScore ?? "—"}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1">
                      {String(score.category).replaceAll("_", " ")}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
        <footer className="text-center text-[10px] text-slate-400 mt-7">
          {data.branding?.footer ||
            `${data.tenantName} · Candidate360 · This is a read-only progress page.`}
        </footer>
      </div>
    </main>
  );
}
