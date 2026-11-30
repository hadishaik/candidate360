"use client";

import { useState } from "react";
import { Tabs } from "antd";
import type { Role } from "@/lib/authz";

import { ResourceManager } from "@/components/shared/resource-manager";
import { TrainingOperations } from "@/features/resources/training-operations";
import { RecordingDistribution } from "@/features/resources/recording-distribution";

const batchField = {
  name: "batchId",
  label: "Batch",
  type: "select" as const,
  required: true,
  sourceResource: "batches",
  optionValue: "_id",
  optionLabel: "name",
  allowedStatuses: ["UPCOMING", "ACTIVE"],
};

const sessionFields = [
  batchField,
  { name: "title", label: "Session title", required: true },
  {
    name: "topic",
    label: "Topic",
    type: "textarea" as const,
  },
  {
    name: "sessionDate",
    label: "Session date",
    type: "date" as const,
    required: true,
  },
  { name: "startTime", label: "Start time" },
  { name: "endTime", label: "End time" },
  {
    name: "mode",
    label: "Mode",
    type: "select" as const,
    options: [
      { label: "Online", value: "ONLINE" },
      { label: "Offline", value: "OFFLINE" },
      { label: "Hybrid", value: "HYBRID" },
    ],
  },
  {
    name: "meetingReference",
    label: "Meeting reference",
    type: "textarea" as const,
  },
  {
    name: "status",
    label: "Status",
    type: "select" as const,
    options: [
      { label: "Planned", value: "PLANNED" },
      { label: "Completed", value: "COMPLETED" },
      { label: "Cancelled", value: "CANCELLED" },
    ],
  },
];

const assessmentFields = [
  batchField,
  { name: "title", label: "Assessment title", required: true },
  {
    name: "category",
    label: "Category",
    type: "select" as const,
    required: true,
    options: [
      { label: "Technical", value: "TECHNICAL" },
      { label: "Practical", value: "PRACTICAL" },
      { label: "Aptitude", value: "APTITUDE" },
      { label: "Communication", value: "COMMUNICATION" },
      { label: "Project", value: "PROJECT" },
      { label: "Mock interview", value: "MOCK_INTERVIEW" },
    ],
  },
  {
    name: "assessmentDate",
    label: "Assessment date",
    type: "date" as const,
    required: true,
  },
  {
    name: "maxScore",
    label: "Maximum score",
    type: "number" as const,
    required: true,
    min: 1,
  },
  {
    name: "description",
    label: "Description",
    type: "textarea" as const,
  },
];

export function TrainingWorkspace({ role }: { role: Role }) {
  const [active, setActive] = useState("sessions");

  const items = [
    {
      key: "sessions",
      label: "Training sessions",
      children: (
        <div className="training-tab-panel">
          <ResourceManager
            resource="trainingSessions"
            title="Training sessions"
            description="Schedule and maintain batch learning sessions."
            fields={sessionFields}
            role={role}
            allowCreate
            allowEdit
            allowArchive={false}
          />
        </div>
      ),
    },
    {
      key: "assessments",
      label: "Assessments",
      children: (
        <div className="training-tab-panel">
          <ResourceManager
            resource="assessments"
            title="Assessments"
            description="Create technical, practical, aptitude and mock-interview assessments."
            fields={assessmentFields}
            role={role}
            allowCreate
            allowEdit
            allowArchive={false}
          />
        </div>
      ),
    },
    {
      key: "attendance",
      label: "Attendance & results",
      children: (
        <div className="training-tab-panel">
          <TrainingOperations role={role} />
        </div>
      ),
    },

    // Google Drive uses an ADMIN-authorized tenant integration.
    // Keep this tab hidden from roles that cannot access its token API.
    ...(role === "ADMIN"
      ? [
          {
            key: "recordings",
            label: "Recordings",
            children: (
              <div className="training-tab-panel">
                <RecordingDistribution />
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Training &amp; preparation</h1>
          <p>
            {role === "ADMIN"
              ? "Manage sessions, attendance, assessment outcomes and training recordings across eligible batches."
              : "Plan sessions, record attendance and manage assessment outcomes for your assigned batches."}
          </p>
        </div>
      </div>

      <div className="surface-card training-workspace-card">
        <Tabs
          activeKey={active}
          onChange={setActive}
          items={items}
        />
      </div>
    </>
  );
}