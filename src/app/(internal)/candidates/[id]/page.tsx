import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { CandidateDetailContent } from "./candidate-detail-content";

export const dynamic = "force-dynamic";

export default async function CandidateDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  return <CandidateDetailContent id={id} role={user.role} />;
}
