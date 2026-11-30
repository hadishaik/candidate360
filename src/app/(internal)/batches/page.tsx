import { ResourceManager } from "@/components/shared/resource-manager";
import { getCurrentUser } from "@/lib/authz";
import { redirect } from "next/navigation";
const fields = [
  { name: "name", label: "Batch name", required: true },
  { name: "code", label: "Batch code", required: true },
  { name: "programmeId", label: "Programme", type: "select" as const, required: true, sourceResource: "programmes", optionValue: "_id", optionLabel: "name", allowedStatuses: ["ACTIVE"] },
  { name: "startDate", label: "Start date", type: "date" as const, required: true },
  { name: "endDate", label: "End date", type: "date" as const, required: true },
  { name: "capacity", label: "Capacity", type: "number" as const, required: true, min: 1 },
  { name: "mode", label: "Mode", type: "select" as const, required: true, options: [{ label: "Online", value: "ONLINE" }, { label: "Offline", value: "OFFLINE" }, { label: "Hybrid", value: "HYBRID" }] },
  { name: "schedule", label: "Schedule", placeholder: "e.g. Mon–Fri · 10:00 AM–1:00 PM" },
  { name: "location", label: "Location / meeting reference" },
  { name: "responsibleTrainerId", label: "Responsible trainer (optional)", type: "select" as const, sourceResource: "users", optionValue: "id", optionLabel: "name", allowedStatuses: ["ACTIVE"] },
  { name: "status", label: "Status", type: "select" as const, required: true, options: [{ label: "Draft", value: "DRAFT" }, { label: "Upcoming", value: "UPCOMING" }, { label: "Active", value: "ACTIVE" }, { label: "Completed", value: "COMPLETED" }, { label: "Archived", value: "ARCHIVED" }] },
];
export default async function BatchesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const isAdmin = user.role === "ADMIN";
  return <ResourceManager resource="batches" title="Batches" description={isAdmin ? "Manage learning cohorts, capacity, schedules and one optional responsible trainer." : "View the active learning cohorts assigned to you and their schedules."} fields={fields} columns={["name", "code", "startDate", "endDate", "capacity", "status"]} detailsHrefPrefix="/batches" role={user.role} allowCreate={isAdmin} allowEdit={isAdmin} allowArchive={isAdmin}/>;
}
