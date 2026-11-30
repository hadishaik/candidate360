import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { CandidatesDirectory } from "./candidates-directory";

export const dynamic = "force-dynamic";

export default async function CandidatesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return <CandidatesDirectory role={user.role} />;
}
