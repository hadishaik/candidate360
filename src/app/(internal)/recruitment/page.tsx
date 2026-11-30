import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import RecruitmentContent from "./recruitment-content";

export const dynamic = "force-dynamic";

export default async function RecruitmentPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!["ADMIN", "RECRUITER", "INTERVIEWER", "TRAINER"].includes(user.role)) redirect("/dashboard");
  return <RecruitmentContent role={user.role}/>;
}
