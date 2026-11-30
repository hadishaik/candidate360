import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { TrainingWorkspace } from "./training-workspace";

export const dynamic = "force-dynamic";

export default async function TrainingPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return <TrainingWorkspace role={user.role}/>;
}
