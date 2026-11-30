import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { SuperAdminConsole } from "@/components/settings/super-admin-console";
export const dynamic = "force-dynamic";
export default async function SuperAdminPage() { const user = await getCurrentUser(); if (!user) redirect("/login"); if (user.role !== "SUPER_ADMIN") redirect("/dashboard"); return <SuperAdminConsole/>; }
