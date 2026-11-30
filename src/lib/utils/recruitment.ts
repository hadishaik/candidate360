/**
 * Pure recruitment lifecycle rules shared by API services and unit tests.
 * Candidate-level outcomes are derived from the candidate's separate applications;
 * these transitions always apply to a single application record.
 */
const applicationTransitions: Record<string, readonly string[]> = {
  APPLIED: ["RESUME_SENT", "SCREENING", "SHORTLISTED", "INTERVIEW_SCHEDULED", "ON_HOLD", "REJECTED", "WITHDRAWN", "CLOSED"],
  RESUME_SENT: ["SCREENING", "SHORTLISTED", "INTERVIEW_SCHEDULED", "ON_HOLD", "REJECTED", "WITHDRAWN", "CLOSED"],
  SCREENING: ["RESUME_SENT", "SHORTLISTED", "INTERVIEW_SCHEDULED", "ON_HOLD", "REJECTED", "WITHDRAWN", "CLOSED"],
  SHORTLISTED: ["INTERVIEW_SCHEDULED", "INTERVIEW_IN_PROGRESS", "ON_HOLD", "REJECTED", "WITHDRAWN", "CLOSED"],
  INTERVIEW_SCHEDULED: ["INTERVIEW_IN_PROGRESS", "OFFER_RECEIVED", "ON_HOLD", "REJECTED", "WITHDRAWN", "CLOSED"],
  INTERVIEW_IN_PROGRESS: ["INTERVIEW_SCHEDULED", "OFFER_RECEIVED", "ON_HOLD", "REJECTED", "WITHDRAWN", "CLOSED"],
  ON_HOLD: ["APPLIED", "RESUME_SENT", "SCREENING", "SHORTLISTED", "INTERVIEW_SCHEDULED", "INTERVIEW_IN_PROGRESS", "OFFER_RECEIVED", "REJECTED", "WITHDRAWN", "CLOSED"],
  OFFER_RECEIVED: ["OFFER_ACCEPTED", "ON_HOLD", "REJECTED", "WITHDRAWN", "CLOSED"],
  OFFER_ACCEPTED: ["PLACED", "PLACEMENT_DROPPED"],
  PLACED: [],
  PLACEMENT_DROPPED: [],
  REJECTED: [],
  WITHDRAWN: [],
  CLOSED: [],
};

const placementTransitions: Record<string, readonly string[]> = {
  OFFER_ACCEPTED: ["JOINED", "DROPPED"],
  JOINED: [],
  DROPPED: [],
};

export function normalizeApplicationStatus(value: unknown): string {
  const status = String(value || "APPLIED");
  if (status === "INTERVIEW") return "INTERVIEW_IN_PROGRESS";
  if (status === "OFFERED") return "OFFER_RECEIVED";
  return status;
}

export function isApplicationTransitionAllowed(
  fromValue: unknown,
  toValue: unknown,
  allowPlacementLifecycle = false,
): boolean {
  const from = normalizeApplicationStatus(fromValue);
  const to = normalizeApplicationStatus(toValue);
  if (from === to) return true;
  if (!allowPlacementLifecycle && ["PLACED", "PLACEMENT_DROPPED"].includes(to)) return false;
  return (applicationTransitions[from] || []).includes(to);
}

export function isPlacementTransitionAllowed(fromValue: unknown, toValue: unknown): boolean {
  const from = String(fromValue || "OFFER_ACCEPTED");
  const to = String(toValue || from);
  return from === to || (placementTransitions[from] || []).includes(to);
}

export function interviewOutcomeApplicationStatus(status: string): string | null {
  if (status === "SCHEDULED") return "INTERVIEW_SCHEDULED";
  if (status === "CLEARED") return "INTERVIEW_IN_PROGRESS";
  if (status === "REJECTED") return "REJECTED";
  if (status === "ON_HOLD") return "ON_HOLD";
  return null;
}
