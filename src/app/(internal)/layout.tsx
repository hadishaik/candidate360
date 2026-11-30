import type { ReactNode, CSSProperties } from "react";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/mongodb";
import { ObjectId } from "mongodb";
import { getCurrentUser } from "@/lib/authz";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";

export const dynamic = "force-dynamic";

export default async function InternalLayout({ children }: { children: ReactNode }) {
  const db = await getDb();
  if (await db.collection("users").countDocuments() === 0) redirect("/setup");
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "SUPER_ADMIN") redirect("/super-admin");
  if (user.role === "CANDIDATE") redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  const tenant = user.tenantId ? await db.collection("tenants").findOne({ _id: new ObjectId(user.tenantId) }) : null;
  const theme = { "--tenant-primary": tenant?.branding?.primaryColor || "#0092b8", "--tenant-secondary": tenant?.branding?.secondaryColor || "#007595" } as CSSProperties;
  return <div className="app-shell" style={theme}><Sidebar role={user.role} logoUrl={tenant?.branding?.logoUrl} tenantName={tenant?.name}/><div className="app-main"><Topbar name={user.name} email={user.email} role={user.role}/><main className="page-content">{children}</main></div></div>;
}
