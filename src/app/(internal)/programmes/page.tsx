import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { ResourceManager } from "@/components/shared/resource-manager";

const fields = [
  { name: "name", label: "Programme name", required: true },
  { name: "code", label: "Programme code", required: true },
  { name: "durationWeeks", label: "Duration (weeks)", type: "number" as const, required: true, min: 1 },
  { name: "status", label: "Status", type: "select" as const, required: true, options: [{ label: "Active", value: "ACTIVE" }, { label: "Inactive", value: "INACTIVE" }] },
  { name: "description", label: "Description", type: "textarea" as const },
];

export const dynamic = "force-dynamic";

export default async function ProgrammesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN") redirect("/dashboard");
  return <ResourceManager resource="programmes" title="Programmes" description="Define the career programmes and learning paths that candidates can enrol into." fields={fields} role="ADMIN"/>;
}
