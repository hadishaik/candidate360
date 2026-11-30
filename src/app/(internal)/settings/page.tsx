import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import SettingsContent from "./settings-content";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN") redirect("/dashboard");
  return <SettingsContent/>;
}
