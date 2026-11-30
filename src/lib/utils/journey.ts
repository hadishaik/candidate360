export type Milestone = { key: string; title: string; weight: number; status: "PENDING" | "COMPLETED" | "WAIVED" | "NOT_APPLICABLE" };

export function calculateJourneyCompletion(milestones: Milestone[]): number {
  const applicable = milestones.filter((item) => item.status !== "WAIVED" && item.status !== "NOT_APPLICABLE");
  const total = applicable.reduce((sum, item) => sum + item.weight, 0);
  if (!total) return 0;
  const completed = applicable.filter((item) => item.status === "COMPLETED").reduce((sum, item) => sum + item.weight, 0);
  return Math.round((completed / total) * 100);
}

export function initialMilestones(): Milestone[] {
  return [
    { key: "profile_verified", title: "Candidate profile verified", weight: 10, status: "COMPLETED" },
    { key: "assessment_completed", title: "Initial assessment completed", weight: 10, status: "PENDING" },
    { key: "training_started", title: "Training started", weight: 10, status: "PENDING" },
    { key: "core_skills", title: "Core skill development", weight: 20, status: "PENDING" },
    { key: "mock_interview", title: "Mock interview completed", weight: 15, status: "PENDING" },
    { key: "resume_ready", title: "Resume approved", weight: 10, status: "PENDING" },
    { key: "applications", title: "Job applications submitted", weight: 10, status: "PENDING" },
    { key: "interviews", title: "Interview process completed", weight: 10, status: "PENDING" },
    { key: "placement", title: "Offer accepted / placement confirmed", weight: 5, status: "PENDING" },
  ];
}
