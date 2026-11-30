import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { BatchDetailContent } from "./batch-detail-content";

export const dynamic = "force-dynamic";

export default async function BatchDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN" && user.role !== "TRAINER") redirect("/dashboard");
  const { id } = await params;
  return <BatchDetailContent id={id} role={user.role} />;
}
