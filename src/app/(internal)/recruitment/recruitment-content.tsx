"use client";

import { useMemo, useState } from "react";
import { Tabs } from "antd";
import type { Role } from "@/lib/authz";
import { ResourceManager } from "@/components/shared/resource-manager";
import { FollowUpTracker } from "@/components/recruitment/follow-up-tracker";
import { RecruitmentDashboard } from "@/components/recruitment/recruitment-dashboard";

const companyFields = [
  { name: "name", label: "Company / partner name", required: true },
  { name: "relationshipType", label: "Relationship type", type: "select" as const, options: [{ label: "Employer", value: "EMPLOYER" }, { label: "Recruitment partner", value: "RECRUITMENT_PARTNER" }, { label: "Employer & partner", value: "BOTH" }] },
  { name: "website", label: "Website" },
  { name: "location", label: "Location" },
  { name: "notes", label: "Internal notes", type: "textarea" as const },
];

const companyContactFields = [
  { name: "companyId", label: "Company", type: "select" as const, sourceResource: "companies", optionValue: "_id", optionLabel: "name", excludeArchived: true, required: true },
  { name: "name", label: "Contact name", required: true },
  { name: "designation", label: "Designation / department" },
  { name: "email", label: "Email", type: "email" as const },
  { name: "phone", label: "Phone" },
  { name: "contactType", label: "Contact type", type: "select" as const, options: [{ label: "HR contact", value: "HR" }, { label: "Hiring manager", value: "HIRING_MANAGER" }, { label: "Recruitment partner", value: "RECRUITMENT_PARTNER" }, { label: "Other", value: "OTHER" }] },
  { name: "status", label: "Status", type: "select" as const, options: [{ label: "Active", value: "ACTIVE" }, { label: "Inactive", value: "INACTIVE" }] },
  { name: "notes", label: "Notes", type: "textarea" as const },
  { name: "companyName", label: "Company", displayOnly: true },
];

const openingFields = [
  { name: "companyId", label: "Company", type: "select" as const, sourceResource: "companies", optionValue: "_id", optionLabel: "name", excludeArchived: true, required: true },
  { name: "title", label: "Job title", required: true },
  { name: "location", label: "Location" },
  { name: "employmentType", label: "Employment type", type: "select" as const, options: [{ label: "Full-time", value: "FULL_TIME" }, { label: "Contract", value: "CONTRACT" }, { label: "Internship", value: "INTERNSHIP" }] },
  { name: "requiredExperienceMin", label: "Minimum experience (years)", type: "number" as const, min: 0, max: 60 },
  { name: "requiredExperienceMax", label: "Maximum experience (years)", type: "number" as const, min: 0, max: 60 },
  { name: "minCtc", label: "Minimum CTC", type: "number" as const },
  { name: "maxCtc", label: "Maximum CTC", type: "number" as const },
  { name: "vacancies", label: "Number of vacancies", type: "number" as const, min: 1, max: 10000, placeholder: "Defaults to 1" },
  { name: "status", label: "Status", type: "select" as const, options: [{ label: "Open", value: "OPEN" }, { label: "On hold", value: "ON_HOLD" }, { label: "Closed", value: "CLOSED" }] },
  { name: "description", label: "Job description", type: "textarea" as const },
  { name: "companyName", label: "Company", displayOnly: true },
];

const applicationFields = [
  { name: "candidateJourneyId", label: "Candidate journey", type: "select" as const, sourceResource: "candidates", optionValue: "journeyId", optionLabel: "fullName", allowedJourneyStatuses: ["ACTIVE"], required: true },
  { name: "jobOpeningId", label: "Job opening", type: "select" as const, sourceResource: "jobOpenings", optionValue: "_id", optionLabel: "title", allowedStatuses: ["OPEN"], required: true },
  { name: "appliedDate", label: "Applied date", type: "date" as const, required: true },
  { name: "status", label: "Application status", type: "select" as const, editOnly: true, options: [
    { label: "Applied", value: "APPLIED" }, { label: "Resume sent", value: "RESUME_SENT" }, { label: "Screening", value: "SCREENING" },
    { label: "Shortlisted", value: "SHORTLISTED" }, { label: "Interview scheduled", value: "INTERVIEW_SCHEDULED" },
    { label: "Interview in progress", value: "INTERVIEW_IN_PROGRESS" }, { label: "On hold", value: "ON_HOLD" },
    { label: "Offer received", value: "OFFER_RECEIVED" }, { label: "Offer accepted", value: "OFFER_ACCEPTED" },
    { label: "Rejected", value: "REJECTED" }, { label: "Withdrawn", value: "WITHDRAWN" }, { label: "Closed", value: "CLOSED" },
    // Retain legacy values so older application records remain editable.
    { label: "Interview (legacy)", value: "INTERVIEW" }, { label: "Offered (legacy)", value: "OFFERED" },
  ] },
  { name: "offeredCtc", label: "Offered CTC (annual)", type: "number" as const, min: 0, help: "Required before moving an application to Offer Accepted." },
  { name: "joiningDate", label: "Expected joining date", type: "date" as const, help: "Required before moving an application to Offer Accepted." },
  { name: "offerNotes", label: "Offer notes", type: "textarea" as const },
  { name: "rejectionReason", label: "Rejection reason", type: "select" as const, options: [
    { label: "Skills mismatch", value: "SKILLS_MISMATCH" }, { label: "Experience mismatch", value: "EXPERIENCE_MISMATCH" },
    { label: "Communication", value: "COMMUNICATION" }, { label: "Salary mismatch", value: "SALARY_MISMATCH" },
    { label: "Role filled", value: "ROLE_FILLED" }, { label: "Other", value: "OTHER" },
  ] },
  { name: "rejectionFeedback", label: "Employer rejection feedback", type: "textarea" as const, help: "Keep actual employer feedback separate from internal notes." },
  { name: "withdrawalReason", label: "Withdrawal reason", type: "textarea" as const },
  { name: "holdReason", label: "On-hold reason", type: "textarea" as const },
  { name: "notes", label: "Internal recruiter / trainer notes", type: "textarea" as const },
  { name: "candidateName", label: "Candidate", displayOnly: true },
  { name: "companyName", label: "Company", displayOnly: true },
  { name: "roleTitle", label: "Role", displayOnly: true },
];

const interviewFields = [
  { name: "applicationId", label: "Application", type: "select" as const, sourceResource: "applications", optionValue: "_id", optionLabel: "candidateName", required: true, createOnly: true },
  { name: "companyName", label: "Company name" },
  { name: "clientOrganization", label: "Client organization" },
  { name: "interviewerId", label: "Interviewer", type: "select" as const, sourceResource: "recruitmentInterviewers", optionValue: "_id", optionLabel: "name", allowedRoles: ["ADMIN", "RECRUITER"] as Role[] },
  { name: "roundName", label: "Interview round", required: true },
  { name: "scheduledAt", label: "Scheduled date & time", type: "datetime-local" as const, required: true },
  { name: "mode", label: "Mode", type: "select" as const, options: [{ label: "Online", value: "ONLINE" }, { label: "Offline", value: "OFFLINE" }, { label: "Phone", value: "PHONE" }] },
  { name: "status", label: "Outcome / status", type: "select" as const, editOnly: true, options: [{ label: "Scheduled", value: "SCHEDULED" }, { label: "Cleared", value: "CLEARED" }, { label: "Rejected", value: "REJECTED" }, { label: "On hold", value: "ON_HOLD" }, { label: "Cancelled", value: "CANCELLED" }] },
  { name: "holdReason", label: "On-hold reason", type: "textarea" as const },
  { name: "nextFollowUpAt", label: "Follow-up date & time", type: "datetime-local" as const },
  { name: "scorecard", label: "Structured scorecard (JSON)", type: "json" as const, placeholder: "[{ \"competency\": \"Problem solving\", \"score\": 4, \"maxScore\": 5, \"comments\": \"Good\" }]" },
  { name: "feedback", label: "Feedback", type: "textarea" as const },
  { name: "outcomeNotes", label: "Outcome notes", type: "textarea" as const },
];

export default function RecruitmentContent({ role }: { role: Role }) {
  const [active, setActive] = useState(role === "INTERVIEWER" ? "interviews" : "dashboard");
  const items = useMemo(() => {
    if (role === "INTERVIEWER") return [
      { key: "interviews", label: "Interviews", children: <ResourceManager resource="interviews" title="Interviews" description="Review assigned interview rounds and capture outcomes and feedback." fields={interviewFields} role={role} allowCreate={false} allowEdit/> },
    ];
    const canManageMasters = role === "ADMIN" || role === "RECRUITER";
    return [
      { key: "dashboard", label: "Overview", children: <RecruitmentDashboard/> },
      ...(canManageMasters ? [
        { key: "companies", label: "Employers", children: <ResourceManager resource="companies" title="Companies & recruitment partners" description="Maintain employer organisations and external recruitment partner organisations." fields={companyFields} columns={["name", "relationshipType", "website", "location"]} role={role}/> },
        { key: "contacts", label: "Contacts", children: <ResourceManager resource="companyContacts" title="Company contacts & partners" description="Maintain HR contacts, hiring managers and recruitment partner contacts for each company." fields={companyContactFields} columns={["companyName", "name", "designation", "contactType", "email", "phone", "status"]} role={role}/> },
        { key: "openings", label: "Open roles", children: <ResourceManager resource="jobOpenings" title="Job openings" description="Track role requirements, experience, CTC range and vacancy count for each employer." fields={openingFields} columns={["companyName", "title", "vacancies", "minCtc", "maxCtc", "status"]} role={role}/> },
      ] : []),
      { key: "applications", label: "Applications", children: <ResourceManager resource="applications" title="Applications" description="Track each candidate's applications independently. Schedule and complete employer touchpoints in the Follow-up command centre." fields={applicationFields} columns={["candidateName", "companyName", "roleTitle", "status", "appliedDate"]} role={role} detailsHrefPrefix="/recruitment/applications" allowCreate allowEdit allowArchive={role === "ADMIN"}/> },
      { key: "followups", label: "Follow-ups", children: <FollowUpTracker role={role as "ADMIN" | "RECRUITER" | "TRAINER"}/> },
      ...(canManageMasters ? [
        { key: "interviews", label: "Interviews", children: <ResourceManager resource="interviews" title="Interviews" description="Schedule interview rounds and capture outcomes and feedback." fields={interviewFields} role={role}/> },
      ] : []),
    ];
  }, [role]);
  return (
    <div className="recruitment-page">
      <div className="recruitment-page-heading">
        <div>
          <div className="page-eyebrow">WORKSPACE / PEOPLE & PLACEMENTS</div>
          <h1>Recruitment</h1>
          <p>Manage employer relationships, open roles, candidate applications and interview follow-ups.</p>
        </div>
      </div>
      <div className="surface-card recruitment-tabs-card">
        <Tabs activeKey={active} onChange={setActive} items={items} />
      </div>
    </div>
  );
}
