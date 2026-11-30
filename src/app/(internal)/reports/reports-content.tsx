"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Select, message } from "antd";
import { Download, FileSpreadsheet, ShieldCheck } from "lucide-react";

type BatchOption = {
  _id: string;
  name: string;
  code?: string;
  enrolledCount?: number;
};

export default function ReportsPage() {
  const [analytics, setAnalytics] = useState<{
    funnel: {
      stage: string;
      candidates: number;
      conversionRate?: number;
      dropOffRate?: number;
    }[];
    interviews: { status: string; count: number }[];
    interviewerPerformance?: {
      interviewerId: string;
      interviews: number;
      averageScore: number;
      scorecardItems: number;
    }[];
    timeToHireDays?: number | null;
    placementsMeasured?: number;
  } | null>(null);
  const [batches, setBatches] = useState<BatchOption[]>([]);
  const [batchId, setBatchId] = useState<string | undefined>();
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [messageApi, contextHolder] = message.useMessage();
  useEffect(() => {
    fetch("/api/tenant/analytics", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Unable to load analytics.");
        setAnalytics(d);
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadBatches() {
      setLoadingBatches(true);

      try {
        const allBatches: BatchOption[] = [];

        let page = 1;
        let totalPages = 1;

        do {
          const response = await fetch(
            `/api/resources/batches?page=${page}&pageSize=100`,
            { cache: "no-store" },
          );

          const data = await response.json();

          if (!response.ok) {
            throw new Error(data.error || "Unable to load batches.");
          }

          allBatches.push(...(data.items || []));

          totalPages = Number(data.pages || 1);
          page++;
        } while (page <= totalPages);

        if (!cancelled) {
          setBatches(allBatches);
        }
      } catch (error) {
        if (!cancelled) {
          setError(
            error instanceof Error ? error.message : "Unable to load batches.",
          );
        }
      } finally {
        if (!cancelled) setLoadingBatches(false);
      }
    }

    void loadBatches();

    return () => {
      cancelled = true;
    };
  }, []);

  async function exportCandidates(format: "xlsx" | "csv" | "pdf" = "xlsx") {
    if (!batchId) {
      setError("Please select a batch before exporting.");
      return;
    }

    setDownloading(true);
    setError("");

    try {
      const query = `?batchId=${encodeURIComponent(batchId)}`;

      const exportUrl =
        format === "pdf"
          ? `/api/exports/candidates/pdf${query}`
          : `/api/exports/candidates${query}${
              format === "csv" ? "&format=csv" : ""
            }`;

      const response = await fetch(exportUrl, {
        cache: "no-store",
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Export failed.");
      }

      const blob = await response.blob();
      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");

      const disposition = response.headers.get("Content-Disposition");
      const filename = disposition?.match(/filename="([^"]+)"/)?.[1];

      const selectedBatch = batches.find((item) => item._id === batchId);
      const batchSlug = (selectedBatch?.code || selectedBatch?.name || "batch")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");

      anchor.href = downloadUrl;
      anchor.download =
        filename ||
        `yi-candidate360-${batchSlug}-${new Date().toISOString().slice(0, 10)}.${format}`;

      anchor.click();

      URL.revokeObjectURL(downloadUrl);

      messageApi.success(
        `${format.toUpperCase()} batch export downloaded successfully.`,
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : "Export failed.");
    } finally {
      setDownloading(false);
    }
  }
  return (
    <>
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>Reports & exports</h1>
          <p>
            Download filtered candidate data and monitor the candidate
            lifecycle.
          </p>
        </div>
      </div>
      {error && <Alert className="mb-4" type="error" showIcon title={error} />}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="surface-card p-5">
          <div className="w-10 h-10 rounded-xl bg-violet-50 text-violet-600 grid place-items-center mb-4">
            <FileSpreadsheet size={20} />
          </div>
          <div className="text-sm font-bold">Candidate master export</div>
          <p className="text-xs text-slate-500 mt-2 mb-5">
            Export all active candidates enrolled in a selected batch, including
            candidate profiles, journey information and employment history.
          </p>
          <div className="flex flex-wrap gap-2 mb-4">
            <Select
              showSearch
              allowClear
              placeholder="Select training batch"
              optionFilterProp="label"
              className="min-w-64"
              loading={loadingBatches}
              value={batchId}
              onChange={setBatchId}
              options={batches.map((batch) => ({
                label: batch.code
                  ? `${batch.name} (${batch.code})`
                  : batch.name,
                value: batch._id,
              }))}
            />
            <Button
              type="primary"
              icon={<Download size={15} />}
              loading={downloading}
              onClick={() => void exportCandidates("xlsx")}
              disabled={!batchId || loadingBatches}
            >
              Excel
            </Button>
            <Button
              loading={downloading}
              onClick={() => void exportCandidates("csv")}
              disabled={!batchId || loadingBatches}
            >
              CSV
            </Button>
            <Button
              loading={downloading}
              onClick={() => void exportCandidates("pdf")}
              disabled={!batchId || loadingBatches}
            >
              PDF
            </Button>
          </div>
          <div className="flex items-start gap-2 rounded-xl bg-teal-50 p-3 text-teal-800">
            <ShieldCheck size={16} className="mt-0.5 shrink-0" />
            <div className="text-[10px] leading-5">
              Standard export excludes secondary contact details, PF identifiers
              and internal notes. Export actions are audited.
            </div>
          </div>
        </section>
        <section className="surface-card p-5">
          <div className="text-sm font-bold">Recruitment funnel analytics</div>
          <div className="grid grid-cols-2 gap-3 mt-4">
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[10px] text-slate-500">
                Average time-to-hire
              </div>
              <div className="text-lg font-bold mt-1">
                {analytics?.timeToHireDays != null
                  ? `${analytics.timeToHireDays} days`
                  : "—"}
              </div>
              <div className="text-[10px] text-slate-400">
                {analytics?.placementsMeasured || 0} placements measured
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-[10px] text-slate-500">
                Interview rounds logged
              </div>
              <div className="text-lg font-bold mt-1">
                {(analytics?.interviews || []).reduce((n, x) => n + x.count, 0)}
              </div>
            </div>
          </div>
          <p className="text-xs text-slate-500 mt-2">
            Current active candidate distribution by configured stage.
            Conversion/drop-off ratios are indicative stage-count comparisons,
            not cohort-based attribution.
          </p>
          <div className="mt-4 space-y-3">
            {(analytics?.funnel || []).map((item) => (
              <div key={item.stage}>
                <div className="flex justify-between text-xs mb-1">
                  <span>{String(item.stage).replaceAll("_", " ")}</span>
                  <b>
                    {item.candidates} · {item.conversionRate ?? 0}% conversion ·{" "}
                    {item.dropOffRate ?? 0}% drop-off
                  </b>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--tenant-primary,#6558f5)]"
                    style={{
                      width: `${Math.max(4, (item.candidates / Math.max(1, ...(analytics?.funnel || []).map((x) => x.candidates))) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))}
            {!analytics?.funnel.length && (
              <div className="text-xs text-slate-400">
                No active journey data yet.
              </div>
            )}
          </div>
          <div className="border-t border-slate-100 mt-5 pt-4">
            <div className="text-xs font-bold mb-2">Interview outcomes</div>
            {(analytics?.interviews || []).map((item) => (
              <div
                key={item.status}
                className="flex justify-between text-xs py-1"
              >
                <span>{item.status}</span>
                <b>{item.count}</b>
              </div>
            ))}
          </div>
          <div className="border-t border-slate-100 mt-5 pt-4">
            <div className="text-xs font-bold mb-2">
              Interviewer performance
            </div>
            {(analytics?.interviewerPerformance || []).map((item) => (
              <div
                key={item.interviewerId}
                className="flex justify-between text-xs py-1"
              >
                <span>{item.interviewerId}</span>
                <b>
                  {item.averageScore.toFixed(1)} avg · {item.interviews}{" "}
                  interviews
                </b>
              </div>
            ))}
            {!analytics?.interviewerPerformance?.length && (
              <div className="text-xs text-slate-400">
                Scorecards will appear after interviews are evaluated.
              </div>
            )}
          </div>
        </section>
        <section className="surface-card p-5">
          <div className="text-sm font-bold">Report coverage</div>
          <p className="text-xs text-slate-500 mt-2">
            Phase 1 reporting focuses on reliable operational views rather than
            predictive analytics.
          </p>
          <div className="mt-5 space-y-3">
            {[
              "Candidates and career profiles",
              "Employment history",
              "Journey stage and completion",
              "Batch and training progress",
              "Applications and placement outcomes",
            ].map((item) => (
              <div
                key={item}
                className="flex items-center gap-2 text-xs text-slate-600"
              >
                <span className="w-1.5 h-1.5 bg-teal-500 rounded-full" />
                {item}
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
