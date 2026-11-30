import { redirect } from "next/navigation";
import { Alert, Button } from "antd";
import { getCurrentUser } from "@/lib/authz";
import { CandidateRegistrationForm } from "./candidate-registration-form";

export const dynamic = "force-dynamic";

export default async function NewCandidatePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN" && user.role !== "RECRUITER") {
    return <div className="access-state surface-card"><div className="page-eyebrow">PERMISSION REQUIRED</div><h1>Candidate registration is Admin-only</h1><p>Trainer accounts can view candidates who are actively enrolled in their assigned batches. Ask an Admin to register this candidate or assign your account to the relevant batch.</p><Button type="primary" href="/candidates">Back to candidates</Button><Alert className="mt-5" type="info" showIcon title="Your Trainer permissions have not changed" description="This restriction protects candidate personal, employment, compensation and PF information. You can continue managing training sessions and assessments for batches assigned to you."/></div>;
  }
  return <CandidateRegistrationForm/>;
}
