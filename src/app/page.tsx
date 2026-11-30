import { redirect } from "next/navigation";
import { getDb } from "@/lib/db/mongodb";
import { getCurrentUser } from "@/lib/authz";

export const dynamic = "force-dynamic";
export default async function HomePage() {
  const db = await getDb();
  const users = await db.collection("users").countDocuments();
  if (!users) redirect("/setup");
  const user = await getCurrentUser();
  redirect(user ? "/dashboard" : "/login");
}
