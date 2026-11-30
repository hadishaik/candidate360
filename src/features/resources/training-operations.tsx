"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Input,
  InputNumber,
  Select,
  Table,
  Tag,
  message,
} from "antd";
import { ClipboardCheck, Save } from "lucide-react";
import type { Role } from "@/lib/authz";

type BasicResource = {
  _id: string;
  title: string;
  batchId: string;
  maxScore?: number;
  sessionDate?: string;
  assessmentDate?: string;
  category?: string;
  status?: string;
};
type Enrollment = {
  _id: string;
  candidateId: string;
  journeyId: string;
  fullName: string;
  currentStage: string;
  journeyCompletionPercentage: number;
};
type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";
type AttendanceEntry = {
  candidateJourneyId: string;
  status: AttendanceStatus;
  remarks?: string;
};
type AssessmentEntry = {
  candidateJourneyId: string;
  score: number;
  feedback?: string;
};

async function parseResponse<T>(
  response: Response,
  fallback: string,
): Promise<T> {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || fallback);
  return data as T;
}

export function TrainingOperations({ role }: { role: Role }) {
  const [sessions, setSessions] = useState<BasicResource[]>([]);
  const [assessments, setAssessments] = useState<BasicResource[]>([]);
  const [sessionId, setSessionId] = useState<string>();
  const [assessmentId, setAssessmentId] = useState<string>();
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [loadedBatchId, setLoadedBatchId] = useState("");
  const [resourcesLoading, setResourcesLoading] = useState(true);
  const [hasEligibleBatches, setHasEligibleBatches] = useState(false);
  const [attendance, setAttendance] = useState<
    Record<string, AttendanceStatus>
  >({});
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [scores, setScores] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [attendanceLoadedSessionId, setAttendanceLoadedSessionId] = useState("");
  const [resultsLoadedAssessmentId, setResultsLoadedAssessmentId] = useState("");
  const [savingAttendance, setSavingAttendance] = useState(false);
  const [savingResults, setSavingResults] = useState(false);
  const [error, setError] = useState("");
  const [messageApi, contextHolder] = message.useMessage();

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/resources/trainingSessions?page=1&pageSize=100", { cache: "no-store" }),
      fetch("/api/resources/assessments?page=1&pageSize=100", { cache: "no-store" }),
      fetch("/api/resources/batches?page=1&pageSize=100", { cache: "no-store" }),
    ])
      .then(async ([sessionResponse, assessmentResponse, batchResponse]) => {
        const [sessionData, assessmentData, batchData] = await Promise.all([
          parseResponse<{ items?: BasicResource[] }>(sessionResponse, "Unable to load sessions."),
          parseResponse<{ items?: BasicResource[] }>(assessmentResponse, "Unable to load assessments."),
          parseResponse<{ items?: { status: string }[] }>(batchResponse, "Unable to load batches."),
        ]);
        return { sessionData, assessmentData, batchData };
      })
      .then(({ sessionData, assessmentData, batchData }) => {
        if (!active) return;
        const eligibleBatches = (batchData.items || []).filter((batch) => ["UPCOMING", "ACTIVE"].includes(batch.status));
        setSessions(sessionData.items || []);
        setAssessments(assessmentData.items || []);
        setHasEligibleBatches(eligibleBatches.length > 0);
        setError("");
      })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load training resources."); })
      .finally(() => { if (active) setResourcesLoading(false); });
    return () => { active = false; };
  }, []);

  const selectedSession = sessions.find((item) => item._id === sessionId);
  const selectedAssessment = assessments.find(
    (item) => item._id === assessmentId,
  );
  const activeBatchId = selectedSession?.batchId || selectedAssessment?.batchId;

  const loading = Boolean(activeBatchId && loadedBatchId !== activeBatchId);
  const attendanceLoading = Boolean(sessionId && attendanceLoadedSessionId !== sessionId);
  const resultsLoading = Boolean(assessmentId && resultsLoadedAssessmentId !== assessmentId);

  useEffect(() => {
    if (!activeBatchId) return;
    let active = true;
    fetch(`/api/batches/${encodeURIComponent(activeBatchId)}/enrollments`, { cache: "no-store" })
      .then((response) => parseResponse<{ items?: Enrollment[] }>(response, "Unable to load enrolled candidates."))
      .then((data) => {
        if (!active) return;
        setEnrollments(data.items || []);
        setError("");
      })
      .catch((cause) => {
        if (active) {
          setEnrollments([]);
          setError(cause instanceof Error ? cause.message : "Unable to load enrolled candidates.");
        }
      })
      .finally(() => { if (active) setLoadedBatchId(activeBatchId); });
    return () => { active = false; };
  }, [activeBatchId]);

  useEffect(() => {
    if (!sessionId) return;
    let active = true;
    fetch(`/api/training/attendance?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" })
      .then((response) => parseResponse<{ items?: AttendanceEntry[] }>(response, "Unable to load saved attendance."))
      .then((data) => {
        if (!active) return;
        setAttendance(Object.fromEntries((data.items || []).map((item) => [item.candidateJourneyId, item.status])));
        setRemarks(Object.fromEntries((data.items || []).map((item) => [item.candidateJourneyId, item.remarks || ""])));
      })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load saved attendance."); })
      .finally(() => { if (active) setAttendanceLoadedSessionId(sessionId); });
    return () => { active = false; };
  }, [sessionId]);

  useEffect(() => {
    if (!assessmentId) return;
    let active = true;
    fetch(`/api/assessments/results?assessmentId=${encodeURIComponent(assessmentId)}`, { cache: "no-store" })
      .then((response) => parseResponse<{ items?: AssessmentEntry[] }>(response, "Unable to load saved assessment results."))
      .then((data) => {
        if (!active) return;
        setScores(Object.fromEntries((data.items || []).map((item) => [item.candidateJourneyId, item.score])));
        setFeedback(Object.fromEntries((data.items || []).map((item) => [item.candidateJourneyId, item.feedback || ""])));
      })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load saved results."); })
      .finally(() => { if (active) setResultsLoadedAssessmentId(assessmentId); });
    return () => { active = false; };
  }, [assessmentId]);

  const sessionOptions = useMemo(
    () =>
      sessions.map((item) => ({
        label: `${item.title} · ${item.sessionDate || ""}`,
        value: item._id,
      })),
    [sessions],
  );
  const assessmentOptions = useMemo(
    () =>
      assessments.map((item) => ({
        label: `${item.title} · ${item.category || ""}`,
        value: item._id,
      })),
    [assessments],
  );

  async function saveAttendance() {
    if (!selectedSession || !enrollments.length) {
      messageApi.warning("Choose a session with enrolled candidates.");
      return;
    }
    const unmarkedCount = enrollments.filter(
      (item) => !attendance[item.journeyId],
    ).length;
    if (unmarkedCount) {
      messageApi.warning(
        `Mark attendance for all candidates. ${unmarkedCount} still need a status.`,
      );
      return;
    }
    setSavingAttendance(true);
    try {
      const response = await fetch("/api/training/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          records: enrollments.map((item) => ({
            candidateJourneyId: item.journeyId,
            status: attendance[item.journeyId],
            remarks: remarks[item.journeyId] || "",
          })),
        }),
      });
      const data = await parseResponse<{ saved: number }>(
        response,
        "Could not save attendance.",
      );
      messageApi.success(`Attendance saved for ${data.saved} candidate(s).`);
    } catch (cause) {
      messageApi.error(
        cause instanceof Error ? cause.message : "Could not save attendance.",
      );
    } finally {
      setSavingAttendance(false);
    }
  }

  async function saveScores() {
    if (!selectedAssessment || !enrollments.length) {
      messageApi.warning("Choose an assessment with enrolled candidates.");
      return;
    }
    const missingCount = enrollments.filter(
      (item) =>
        scores[item.journeyId] == null ||
        !Number.isFinite(scores[item.journeyId]),
    ).length;
    if (missingCount) {
      messageApi.warning(
        `Enter a valid score for every candidate. ${missingCount} still need a score.`,
      );
      return;
    }
    setSavingResults(true);
    try {
      const response = await fetch("/api/assessments/results", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assessmentId,
          results: enrollments.map((item) => ({
            candidateJourneyId: item.journeyId,
            score: scores[item.journeyId],
            feedback: feedback[item.journeyId] || "",
          })),
        }),
      });
      const data = await parseResponse<{ saved: number }>(
        response,
        "Could not save assessment results.",
      );
      messageApi.success(`Saved ${data.saved} assessment result(s).`);
    } catch (cause) {
      messageApi.error(
        cause instanceof Error
          ? cause.message
          : "Could not save assessment results.",
      );
    } finally {
      setSavingResults(false);
    }
  }

  const attendanceColumns = [
    {
      title: "Candidate",
      dataIndex: "fullName",
      render: (value: string, row: Enrollment) => (
        <div>
          <div className="text-xs font-semibold">{value}</div>
          <div className="text-[10px] text-slate-400">
            {row.journeyCompletionPercentage}% journey completion
          </div>
        </div>
      ),
    },
    {
      title: "Attendance",
      key: "status",
      render: (_: unknown, row: Enrollment) => (
        <Select
          size="small"
          className="min-w-32"
          placeholder="Mark status"
          value={attendance[row.journeyId]}
          onChange={(value: AttendanceStatus) =>
            setAttendance((current) => ({ ...current, [row.journeyId]: value }))
          }
          options={[
            { label: "Present", value: "PRESENT" },
            { label: "Absent", value: "ABSENT" },
            { label: "Late", value: "LATE" },
            { label: "Excused", value: "EXCUSED" },
          ]}
        />
      ),
    },
    {
      title: "Candidate-visible remarks",
      key: "remarks",
      render: (_: unknown, row: Enrollment) => (
        <Input
          size="small"
         placeholder="Visible to candidate (optional)"
          value={remarks[row.journeyId] || ""}
          onChange={(event) =>
            setRemarks((current) => ({
              ...current,
              [row.journeyId]: event.target.value,
            }))
          }
        />
      ),
    },
  ];

  const scoreColumns = [
    {
      title: "Candidate",
      dataIndex: "fullName",
      render: (value: string, row: Enrollment) => (
        <div>
          <div className="text-xs font-semibold">{value}</div>
          <div className="text-[10px] text-slate-400">
            {row.currentStage?.replaceAll("_", " ")}
          </div>
        </div>
      ),
    },
    {
      title: `Score / ${selectedAssessment?.maxScore || "max"}`,
      key: "score",
      render: (_: unknown, row: Enrollment) => (
        <InputNumber
          size="small"
          min={0}
          max={selectedAssessment?.maxScore}
          value={scores[row.journeyId]}
          onChange={(value) =>
            setScores((current) => {
              const next = { ...current };
              if (value == null) delete next[row.journeyId];
              else next[row.journeyId] = Number(value);
              return next;
            })
          }
        />
      ),
    },
    {
      title: "Evaluator feedback",
      key: "feedback",
      render: (_: unknown, row: Enrollment) => (
        <Input
          size="small"
          placeholder="Optional feedback"
          value={feedback[row.journeyId] || ""}
          onChange={(event) =>
            setFeedback((current) => ({
              ...current,
              [row.journeyId]: event.target.value,
            }))
          }
        />
      ),
    },
  ];

  return (
    <div className="training-operations">
      {contextHolder}
      {error && <Alert className="mb-4" type="error" showIcon title={error} />}
      {!resourcesLoading && !hasEligibleBatches && (
        <Alert
          className="mb-5"
          type="info"
          showIcon
          title={
            role === "TRAINER"
              ? "No active batch is assigned to your Trainer account"
              : "Create a batch before recording training activity"
          }
          description={
            role === "TRAINER"
              ? "An Admin must assign you as the responsible trainer for an active or upcoming batch. Once assigned, the batch and its enrolled candidates will appear here."
              : "Create an active or upcoming batch, optionally assign a responsible trainer, and enrol candidates. You can then schedule sessions and record attendance and assessment results."
          }
          action={
            role === "ADMIN" ? (
              <Button size="small" href="/batches">
                Open batches
              </Button>
            ) : undefined
          }
        />
      )}
      {!resourcesLoading &&
        hasEligibleBatches &&
        sessions.length === 0 &&
        assessments.length === 0 && (
          <Alert
            type="info"
            showIcon
            title="No training sessions or assessments yet"
            description="Create a training session or assessment in the first two tabs. Your eligible batches are available in the batch selector."
          />
        )}

      <section className="training-operation-section">
        <div className="training-operation-heading">
          <div className="training-operation-title">
            <ClipboardCheck size={16} className="text-violet-600" />
            Record attendance
          </div>
          <div className="training-operation-description">
            Select a session, review saved marks and update the attendance for
            its active enrolments.
          </div>
        </div>
        <div className="training-operation-toolbar">
          <Select
            showSearch
            optionFilterProp="label"
            className="training-operation-select"
            placeholder="Select a training session"
            value={sessionId}
            onChange={(value) => {
              setSessionId(value);
              setAssessmentId(undefined);
              setLoadedBatchId("");
              setAttendanceLoadedSessionId("");
              setResultsLoadedAssessmentId("");
              setEnrollments([]);
              setAttendance({});
              setRemarks({});
              setScores({});
              setFeedback({});
            }}
            options={sessionOptions}
            loading={resourcesLoading}
            allowClear
          />
          <Tag color="blue">{enrollments.length} enrolled</Tag>
          <Button
            type="primary"
            icon={<Save size={14} />}
            loading={savingAttendance}
            disabled={
              !sessionId || !enrollments.length || attendanceLoading || loading
            }
            onClick={() => void saveAttendance()}
          >
            Save attendance
          </Button>
        </div>
        {selectedSession && (
          <div className="training-selected-context">
            {selectedSession.title} · {selectedSession.sessionDate} · Batch{" "}
            {selectedSession.batchId}
          </div>
        )}
        <Table
          rowKey="journeyId"
          columns={attendanceColumns}
          dataSource={enrollments}
          loading={loading || attendanceLoading}
          pagination={false}
          size="small"
          scroll={{ x: 600 }}
          locale={{
            emptyText: sessionId
              ? "No active candidates are enrolled in this batch."
              : "Select a training session to load its candidates.",
          }}
        />
      </section>

      <div className="training-operation-divider" />

      <section className="training-operation-section">
        <div className="training-operation-heading">
          <div className="training-operation-title">Assessment results</div>
          <div className="training-operation-description">
            Previously saved scores are loaded automatically when you select an
            assessment.
          </div>
        </div>
        <div className="training-operation-toolbar">
          <Select
            showSearch
            optionFilterProp="label"
            className="training-operation-select"
            placeholder="Select an assessment"
            value={assessmentId}
            onChange={(value) => {
              setAssessmentId(value);
              setSessionId(undefined);
              setLoadedBatchId("");
              setAttendanceLoadedSessionId("");
              setResultsLoadedAssessmentId("");
              setEnrollments([]);
              setAttendance({});
              setRemarks({});
              setScores({});
              setFeedback({});
            }}
            options={assessmentOptions}
            loading={resourcesLoading}
            allowClear
          />
          {selectedAssessment && (
            <Tag color="purple">
              Maximum score: {selectedAssessment.maxScore}
            </Tag>
          )}
          <Button
            type="primary"
            icon={<Save size={14} />}
            loading={savingResults}
            disabled={
              !assessmentId || !enrollments.length || resultsLoading || loading
            }
            onClick={() => void saveScores()}
          >
            Save results
          </Button>
        </div>
        <Table
          rowKey="journeyId"
          columns={scoreColumns}
          dataSource={enrollments}
          loading={loading || resultsLoading}
          pagination={false}
          size="small"
          scroll={{ x: 650 }}
          locale={{
            emptyText: assessmentId
              ? "No active candidates are enrolled in this batch."
              : "Select an assessment to load its candidates.",
          }}
        />
      </section>
    </div>
  );
}
