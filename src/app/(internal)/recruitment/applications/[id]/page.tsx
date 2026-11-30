import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { ApplicationActivityPanel } from "@/components/recruitment/application-activity-panel";

export const dynamic = "force-dynamic";

export default async function ApplicationDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!["ADMIN", "RECRUITER", "TRAINER"].includes(user.role)) redirect("/dashboard");
  const { id } = await params;
  return <ApplicationActivityPanel id={id}/>;
}
