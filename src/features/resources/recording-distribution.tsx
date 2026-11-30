"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Select, Spin, Tag } from "antd";
import {
  Cloud,
  Film,
  Users,
  CalendarDays,
  RefreshCw,
  X,
  CheckCircle2,
} from "lucide-react";

import {
  GoogleDrivePicker,
  type SelectedDriveRecording,
} from "@/features/resources/google-drive-picker";

type TrainingSession = {
  _id: string;
  title: string;
  batchId: string;
  sessionDate?: string;
  status?: string;
  topic?: string;
};

type Batch = {
  _id: string;
  name: string;
  code?: string;
  status?: string;
};

type Enrollment = {
  _id: string;
  journeyId: string;
  candidateId: string;
  fullName: string;
};

async function parseResponse<T>(
  response: Response,
  fallback: string,
): Promise<T> {
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || fallback);
  }

  return data as T;
}

function formatDate(value?: string): string {
  if (!value) return "Date unavailable";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function RecordingDistribution() {
  const [sessions, setSessions] = useState<TrainingSession[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);

  const [sessionId, setSessionId] = useState<string>();
  const [recording, setRecording] = useState<SelectedDriveRecording | null>(
    null,
  );

  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);

  const [loadingResources, setLoadingResources] = useState(true);
  const [loadingEnrollments, setLoadingEnrollments] = useState(false);
  const [error, setError] = useState("");

  const [distributing, setDistributing] = useState(false);

  const [distributionResult, setDistributionResult] = useState<{
    total: number;
    shared: number;
    failed: number;
    skipped: number;
  } | null>(null);

  const selectedSession = useMemo(
    () => sessions.find((session) => session._id === sessionId),
    [sessions, sessionId],
  );

  const selectedBatch = useMemo(
    () => batches.find((batch) => batch._id === selectedSession?.batchId),
    [batches, selectedSession],
  );

  const completedSessions = useMemo(
    () => sessions.filter((session) => session.status === "COMPLETED"),
    [sessions],
  );

  // The fetcher is side-effect free; state is committed only after its promise resolves.
  const fetchResources = useCallback(async () => {
    const [sessionResponse, batchResponse] = await Promise.all([
      fetch("/api/resources/trainingSessions?page=1&pageSize=100", {
        cache: "no-store",
      }),
      fetch("/api/resources/batches?page=1&pageSize=100", {
        cache: "no-store",
      }),
    ]);
    const [sessionData, batchData] = await Promise.all([
      parseResponse<{ items?: TrainingSession[] }>(
        sessionResponse,
        "Unable to load training sessions.",
      ),
      parseResponse<{ items?: Batch[] }>(
        batchResponse,
        "Unable to load batches.",
      ),
    ]);
    return {
      sessions: sessionData.items || [],
      batches: batchData.items || [],
    };
  }, []);

  const loadResources = useCallback(async () => {
    setLoadingResources(true);
    try {
      const data = await fetchResources();
      setSessions(data.sessions);
      setBatches(data.batches);
      setError("");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to load training resources.",
      );
    } finally {
      setLoadingResources(false);
    }
  }, [fetchResources]);

  useEffect(() => {
    let active = true;
    fetchResources()
      .then((data) => {
        if (!active) return;
        setSessions(data.sessions);
        setBatches(data.batches);
        setError("");
      })
      .catch((cause) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : "Unable to load training resources.",
          );
      })
      .finally(() => {
        if (active) setLoadingResources(false);
      });
    return () => {
      active = false;
    };
  }, [fetchResources]);

  // Load all active enrolled candidates for the selected session's batch.
  const selectedBatchId = selectedSession?.batchId;
  useEffect(() => {
    if (!selectedBatchId) return;
    let active = true;
    fetch(`/api/batches/${encodeURIComponent(selectedBatchId)}/enrollments`, {
      cache: "no-store",
    })
      .then((response) =>
        parseResponse<{ items?: Enrollment[] }>(
          response,
          "Unable to load enrolled candidates.",
        ),
      )
      .then((data) => {
        if (active) {
          setEnrollments(data.items || []);
          setError("");
        }
      })
      .catch((cause) => {
        if (active) {
          setEnrollments([]);
          setError(
            cause instanceof Error
              ? cause.message
              : "Unable to load batch candidates.",
          );
        }
      })
      .finally(() => {
        if (active) setLoadingEnrollments(false);
      });
    return () => {
      active = false;
    };
  }, [selectedBatchId]);

  async function handleDistribute() {
    if (!sessionId || !recording || distributing) return;

    setDistributing(true);
    setError("");
    setDistributionResult(null);

    try {
      const response = await fetch("/api/training/recordings/distribute", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sessionId,
          fileId: recording.fileId,
          fileName: recording.name,
          mimeType: recording.mimeType,
          webViewLink: recording.webViewLink,
        }),
      });

      const result = await parseResponse<{
        total: number;
        shared: number;
        failed: number;
        skipped: number;
      }>(response, "Unable to distribute training recording.");

      setDistributionResult(result);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Recording distribution failed.",
      );
    } finally {
      setDistributing(false);
    }
  }

  function handleSessionChange(value?: string) {
    setSessionId(value);
    setRecording(null);
    setEnrollments([]);
    setLoadingEnrollments(Boolean(value));
    setError("");
    setDistributionResult(null);
  }

  function handleRecordingSelect(selected: SelectedDriveRecording) {
    setRecording(selected);
    setError("");
    setDistributionResult(null);
  }

  function clearRecording() {
    setRecording(null);
  }

  if (loadingResources) {
    return (
      <div className="flex min-h-48 items-center justify-center">
        <Spin description="Loading training resources..." />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Training recording distribution
          </h2>

          <p className="mt-1 text-xs text-slate-500">
            Select a completed session and its Google Drive recording to prepare
            batch-wise distribution.
          </p>
        </div>

        <Button
          icon={<RefreshCw size={14} />}
          onClick={() => void loadResources()}
          loading={loadingResources}
        >
          Refresh
        </Button>
      </div>

      {error && (
        <Alert
          type="error"
          showIcon
          closable
          title={error}
          onClose={() => setError("")}
        />
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div>
          <label className="mb-2 block text-xs font-semibold text-slate-700">
            1. Select completed training session
          </label>

          <Select
            showSearch
            allowClear
            className="w-full"
            placeholder="Choose a completed training session"
            optionFilterProp="label"
            value={sessionId}
            onChange={handleSessionChange}
            options={completedSessions.map((session) => ({
              label: `${session.title} — ${formatDate(session.sessionDate)}`,
              value: session._id,
            }))}
            notFoundContent="No completed training sessions found."
          />

          {completedSessions.length === 0 && (
            <p className="mt-2 text-xs text-amber-600">
              Complete a training session before adding its recording.
            </p>
          )}
        </div>

        {selectedSession && (
          <div className="rounded-lg bg-slate-50 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <CalendarDays size={16} className="text-slate-500" />
              {selectedSession.title}
            </div>

            <div className="mt-2 flex flex-wrap gap-2">
              <Tag color="success">Completed</Tag>
              <Tag color="blue">{selectedBatch?.name || "Selected batch"}</Tag>
            </div>

            <p className="mt-2 text-xs text-slate-500">
              {formatDate(selectedSession.sessionDate)}
              {selectedSession.topic ? ` · ${selectedSession.topic}` : ""}
            </p>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            2. Select Google Drive recording
          </h3>

          <p className="mt-1 text-xs text-slate-500">
            Choose the existing training video from the connected YI Google
            Drive account.
          </p>
        </div>

        {!sessionId ? (
          <Alert
            type="info"
            showIcon
            title="Select a training session first."
          />
        ) : (
          <GoogleDrivePicker
            onSelect={handleRecordingSelect}
            disabled={!selectedSession}
          />
        )}

        {recording && (
          <div className="rounded-lg border border-green-200 bg-green-50 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <Film size={22} className="mt-1 shrink-0 text-green-700" />

                <div className="min-w-0">
                  <div className="break-words text-sm font-semibold text-green-900">
                    {recording.name}
                  </div>

                  <div className="mt-1 text-xs text-green-700">
                    {recording.mimeType}
                  </div>

                  <a
                    href={recording.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-block text-xs font-medium text-blue-700 underline"
                  >
                    Open recording in Google Drive
                  </a>
                </div>
              </div>

              <Button
                danger
                type="text"
                size="small"
                icon={<X size={15} />}
                onClick={clearRecording}
                aria-label="Remove selected recording"
              />
            </div>

            <div className="mt-3 flex items-center gap-2 text-xs font-semibold text-green-800">
              <CheckCircle2 size={14} />
              Recording selected
            </div>
          </div>
        )}
      </div>

      {selectedSession && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              3. Distribution audience
            </h3>

            <p className="mt-1 text-xs text-slate-500">
              All active candidates enrolled in this batch will receive
              individual Google Drive Viewer access.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Users size={15} />
                Eligible candidates
              </div>

              <div className="mt-2 text-2xl font-bold text-slate-900">
                {loadingEnrollments ? (
                  <Spin size="small" />
                ) : (
                  enrollments.length
                )}
              </div>

              <div className="mt-1 text-[11px] text-slate-500">
                Active batch enrollments
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 p-4">
              <div className="text-xs text-slate-500">
                Google Drive permission
              </div>

              <div className="mt-2 text-lg font-bold text-slate-900">
                Viewer
              </div>

              <div className="mt-1 text-[11px] text-slate-500">
                Individual reader access
              </div>
            </div>
          </div>

          {loadingEnrollments ? (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Spin size="small" />
              Loading batch recipients...
            </div>
          ) : enrollments.length === 0 ? (
            <Alert
              type="warning"
              showIcon
              title="No active candidates enrolled"
              description="This batch currently has no eligible recipients."
            />
          ) : (
            <Alert
              type="success"
              showIcon
              title={`${enrollments.length} candidates ready for distribution`}
              description="Candidate email addresses will be resolved securely by the server during distribution. No attendance filter will be applied."
            />
          )}
        </div>
      )}

      {selectedSession && recording && enrollments.length > 0 && (
        <div className="space-y-4">
          <Alert
            type="info"
            showIcon
            message={`${enrollments.length} candidates ready for distribution`}
            description="Each candidate will receive individual Google Drive Viewer access."
          />

          <div className="flex justify-end">
            <Button
              type="primary"
              size="large"
              icon={<Cloud size={16} />}
              loading={distributing}
              disabled={distributing || loadingEnrollments}
              onClick={handleDistribute}
            >
              {distributing ? "Distributing..." : "Save & Distribute"}
            </Button>
          </div>
        </div>
      )}

      {distributionResult && (
        <Alert
          showIcon
          type={distributionResult.failed > 0 ? "warning" : "success"}
          message="Recording distribution completed"
          description={
            <div className="space-y-1">
              <p>Total recipients: {distributionResult.total}</p>
              <p>Successfully shared: {distributionResult.shared}</p>
              <p>Failed: {distributionResult.failed}</p>
              <p>Already shared: {distributionResult.skipped}</p>
            </div>
          }
        />
      )}
    </div>
  );
}
