import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { ResourceManager } from "@/components/shared/resource-manager";

const fields = [
  { name: "applicationId", label: "Linked application", displayOnly: true },
  { name: "companyName", label: "Company", required: true },
  { name: "designation", label: "Designation", required: true },
  { name: "joiningDate", label: "Joining date", type: "date" as const, required: true },
  { name: "ctc", label: "Offered CTC", type: "number" as const, required: true },
  { name: "status", label: "Placement status", type: "select" as const, required: true, options: [{ label: "Offer accepted", value: "OFFER_ACCEPTED" }, { label: "Joined", value: "JOINED" }, { label: "Dropped", value: "DROPPED" }] },
  { name: "dropReason", label: "Reason for drop", type: "textarea" as const },
  { name: "joinedAt", label: "Joining confirmation date", type: "date" as const },
];

export const dynamic = "force-dynamic";

export default async function PlacementsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN") redirect("/dashboard");
  return <ResourceManager resource="placements" title="Placements" description="Accepted offers automatically create a linked placement. Confirm joining or record a dropped offer here." fields={fields} columns={["companyName", "designation", "joiningDate", "ctc", "status"]} role="ADMIN" allowCreate={false} allowEdit/>;
}
