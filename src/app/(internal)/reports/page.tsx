import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import ReportsContent from "./reports-content";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN" && user.role !== "RECRUITER") redirect("/dashboard");
  return <ReportsContent/>;
}
