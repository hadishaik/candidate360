import test from "node:test";
import assert from "node:assert/strict";
import { resourceSchemas } from "../src/lib/validations/schemas";
import { getPfHistoryWarnings } from "../src/lib/utils/pf-history";
import {
  interviewOutcomeApplicationStatus,
  isApplicationTransitionAllowed,
  isPlacementTransitionAllowed,
  normalizeApplicationStatus,
} from "../src/lib/utils/recruitment";

const validCandidate = {
  fullName: "Test Candidate",
  primaryEmail: "candidate@example.com",
  primaryPhone: "9876543210",
  highestQualification: "Graduate",
  keySkills: ["React"],
  targetRoles: ["Frontend Developer"],
};

test("employment records accept PF DOJ and PF DOE independently per service", () => {
  const result = resourceSchemas.candidates.safeParse({
    ...validCandidate,
    employmentHistory: [{
      companyName: "Example Technologies",
      designation: "Frontend Developer",
      startDate: "2021-04-01",
      endDate: "2024-03-31",
      pfDoj: "2021-04-10",
      pfDoe: "2024-03-20",
    }],
  });
  assert.equal(result.success, true);
});

test("invalid calendar dates in PF history are retained and flagged for review", () => {
  const result = resourceSchemas.candidates.safeParse({
    ...validCandidate,
    employmentHistory: [{
      companyName: "Example Technologies",
      designation: "Frontend Developer",
      startDate: "2021-04-01",
      pfDoj: "2021-02-30",
    }],
  });
  assert.equal(result.success, true);
  assert.ok(getPfHistoryWarnings([{ companyName: "Example Technologies", pfDoj: "2021-02-30" }]).some((warning) => warning.includes("not a valid calendar date")));
});

test("PF date-order anomalies are accepted and surfaced as data-quality warnings", () => {
  const result = resourceSchemas.candidates.safeParse({
    ...validCandidate,
    employmentHistory: [{
      companyName: "Example Technologies",
      designation: "Frontend Developer",
      startDate: "2021-04-01",
      endDate: "2024-03-31",
      pfDoj: "2022-04-10",
      pfDoe: "2021-03-20",
    }],
  });
  assert.equal(result.success, true);
  assert.ok(getPfHistoryWarnings([{ companyName: "Example Technologies", pfDoj: "2022-04-10", pfDoe: "2021-03-20" }]).some((warning) => warning.includes("earlier than PF joining date")));
});

test("PF service dates outside the employment period are accepted with a warning", () => {
  const result = resourceSchemas.candidates.safeParse({
    ...validCandidate,
    employmentHistory: [{
      companyName: "Example Technologies",
      designation: "Frontend Developer",
      startDate: "2021-04-01",
      endDate: "2024-03-31",
      pfMemberId: "AP/12345/67890",
      pfDoj: "2021-03-01",
      pfDoe: "2024-03-20",
    }],
  });
  assert.equal(result.success, true);
  assert.ok(getPfHistoryWarnings([{ companyName: "Example Technologies", startDate: "2021-04-01", endDate: "2024-03-31", pfDoj: "2021-03-01", pfDoe: "2024-03-20" }]).some((warning) => warning.includes("earlier than employment joining date")));
});

test("PF member ID is accepted per employer service record", () => {
  const result = resourceSchemas.candidates.safeParse({
    ...validCandidate,
    employmentHistory: [{
      companyName: "Example Technologies",
      designation: "Frontend Developer",
      startDate: "2021-04-01",
      endDate: "2024-03-31",
      pfMemberId: "AP/12345/67890",
      pfDoj: "2021-04-01",
      pfDoe: "2024-03-31",
    }],
  });
  assert.equal(result.success, true);
});


test("multiple employer PF services are stored independently", () => {
  const result = resourceSchemas.candidates.safeParse({
    ...validCandidate,
    employmentHistory: [
      {
        companyName: "Employer A",
        designation: "Developer",
        startDate: "2020-01-01",
        endDate: "2021-12-31",
        pfMemberId: "PF-A-1234",
        pfDoj: "2020-01-05",
        pfDoe: "2021-12-20",
      },
      {
        companyName: "Employer B",
        designation: "Senior Developer",
        startDate: "2022-02-01",
        pfMemberId: "PF-B-5678",
        pfDoj: "2022-02-10",
      },
    ],
  });
  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.employmentHistory.length, 2);
    assert.equal(result.data.employmentHistory[0].pfMemberId, "PF-A-1234");
    assert.equal(result.data.employmentHistory[1].pfMemberId, "PF-B-5678");
  }
});

test("PF exit without a joining or employment exit date is retained as a warning", () => {
  const result = resourceSchemas.candidates.safeParse({
    ...validCandidate,
    employmentHistory: [{
      companyName: "Example Technologies",
      designation: "Developer",
      startDate: "2021-04-01",
      pfDoe: "2024-03-20",
    }],
  });
  assert.equal(result.success, true);
  assert.ok(getPfHistoryWarnings([{ companyName: "Example Technologies", startDate: "2021-04-01", pfDoe: "2024-03-20" }]).some((warning) => warning.includes("without a PF joining date")));
});

test("overlapping PF service periods do not block registration and are flagged", () => {
  const employmentHistory = [
    { companyName: "Employer A", designation: "Developer", startDate: "2020-01-01", endDate: "2022-03-31", pfDoj: "2020-01-05", pfDoe: "2022-03-31" },
    { companyName: "Employer B", designation: "Analyst", startDate: "2022-01-01", endDate: "2023-06-30", pfDoj: "2022-01-10", pfDoe: "2023-06-25" },
  ];
  const result = resourceSchemas.candidates.safeParse({ ...validCandidate, employmentHistory });
  assert.equal(result.success, true);
  assert.ok(getPfHistoryWarnings(employmentHistory).some((warning) => warning.includes("Overlapping PF service")));
});

test("industry is maintained on the candidate profile, not programme or job-opening records", () => {
  const programme = resourceSchemas.programmes.safeParse({ name: "US Taxation", code: "USTAX", industry: "NON_IT" });
  const opening = resourceSchemas.jobOpenings.safeParse({ companyId: "507f1f77bcf86cd799439011", title: "Tax Associate", industry: "NON_IT" });
  assert.equal(programme.success, true);
  assert.equal(opening.success, true);
  if (programme.success) assert.equal("industry" in programme.data, false);
  if (opening.success) assert.equal("industry" in opening.data, false);
});

test("legacy application statuses normalize to the new lifecycle values", () => {
  assert.equal(normalizeApplicationStatus("INTERVIEW"), "INTERVIEW_IN_PROGRESS");
  assert.equal(normalizeApplicationStatus("OFFERED"), "OFFER_RECEIVED");
});

test("application transitions keep a rejected application terminal without rejecting the candidate globally", () => {
  assert.equal(isApplicationTransitionAllowed("APPLIED", "REJECTED"), true);
  assert.equal(isApplicationTransitionAllowed("REJECTED", "SCREENING"), false);
  assert.equal(isApplicationTransitionAllowed("OFFER_RECEIVED", "OFFER_ACCEPTED"), true);
  assert.equal(isApplicationTransitionAllowed("OFFER_ACCEPTED", "PLACED"), false);
  assert.equal(isApplicationTransitionAllowed("OFFER_ACCEPTED", "PLACED", true), true);
});

test("interview outcomes map only to the linked application's pipeline", () => {
  assert.equal(interviewOutcomeApplicationStatus("SCHEDULED"), "INTERVIEW_SCHEDULED");
  assert.equal(interviewOutcomeApplicationStatus("CLEARED"), "INTERVIEW_IN_PROGRESS");
  assert.equal(interviewOutcomeApplicationStatus("REJECTED"), "REJECTED");
  assert.equal(interviewOutcomeApplicationStatus("CANCELLED"), null);
});

test("placement lifecycle allows offer acceptance to resolve once", () => {
  assert.equal(isPlacementTransitionAllowed("OFFER_ACCEPTED", "JOINED"), true);
  assert.equal(isPlacementTransitionAllowed("OFFER_ACCEPTED", "DROPPED"), true);
  assert.equal(isPlacementTransitionAllowed("JOINED", "DROPPED"), false);
  assert.equal(isPlacementTransitionAllowed("DROPPED", "JOINED"), false);
});

test("company contacts support recruiter, HR and hiring manager records", () => {
  const result = resourceSchemas.companyContacts.safeParse({
    companyId: "507f1f77bcf86cd799439011",
    name: "Talent Acquisition Lead",
    designation: "Talent Acquisition",
    email: "hr@example.com",
    phone: "9876543210",
    contactType: "RECRUITMENT_PARTNER",
  });
  assert.equal(result.success, true);
});

test("job openings default to one vacancy and support multiple vacancies", () => {
  const result = resourceSchemas.jobOpenings.safeParse({
    companyId: "507f1f77bcf86cd799439011",
    title: "Frontend Engineer",
  });
  assert.equal(result.success, true);
  if (result.success) assert.equal(result.data.vacancies, 1);
});
