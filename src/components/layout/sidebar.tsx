"use client";

import Link from "next/link";
import type { ComponentType } from "react";
import { usePathname } from "next/navigation";
import { BarChart3, BookOpen, BriefcaseBusiness, FileChartColumn, GraduationCap, LayoutDashboard, Layers3, Settings2, Users, Workflow } from "lucide-react";
import type { Role } from "@/lib/authz";

type Item = { href: string; label: string; icon: ComponentType<{ size?: number; strokeWidth?: number }> };

export function Sidebar({ role, logoUrl, tenantName }: { role: Role; logoUrl?: string; tenantName?: string }) {
  const pathname = usePathname();
  const core: Item[] = [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/candidates", label: "Candidates", icon: Users },
    { href: "/batches", label: "Batches", icon: Layers3 },
    { href: "/training", label: "Training & Assessments", icon: GraduationCap },
  ];
  const admin: Item[] = [
    { href: "/programmes", label: "Programmes", icon: BookOpen },
    { href: "/recruitment", label: "Recruitment", icon: BriefcaseBusiness },
    { href: "/placements", label: "Placements", icon: Workflow },
    { href: "/reports", label: "Reports & Exports", icon: FileChartColumn },
    { href: "/settings", label: "Settings", icon: Settings2 },
  ];
  const recruiterItems = admin.filter(item => ["/recruitment", "/reports"].includes(item.href));
  const interviewerItems = admin.filter(item => item.href === "/recruitment");
  const trainerItems: Item[] = [{ href: "/recruitment", label: "Applications & Follow-ups", icon: BriefcaseBusiness }];
  const render = (items: Item[]) => items.map((item) => {
    const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
    const Icon = item.icon;
    return <Link key={item.href} href={item.href} className={`nav-link ${active ? "active" : ""}`}><Icon size={17} strokeWidth={1.8}/><span>{item.label}</span></Link>;
  });
  return (
    <aside className="app-sidebar">
      <div className="brand"><div className="brand-mark" style={logoUrl ? { backgroundImage: `url("${logoUrl}")`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}>{logoUrl ? "" : "YI"}</div><div><div className="brand-name">{tenantName || "Candidate360"}</div><div className="brand-sub">Candidate operations</div></div></div>
      <nav className="sidebar-nav">
        <div className="nav-label">Daily work</div>{render(core)}
        {role === "ADMIN" && <><div className="nav-label">Manage</div>{render(admin)}</>}{role === "RECRUITER" && <><div className="nav-label">Recruitment</div>{render(recruiterItems)}</>}{role === "INTERVIEWER" && <><div className="nav-label">Interviews</div>{render(interviewerItems)}</>}{role === "TRAINER" && <><div className="nav-label">Recruitment</div>{render(trainerItems)}</>}
      </nav>
      <div className="sidebar-foot"><div className="flex items-center gap-2"><BarChart3 size={14}/> Candidate operations</div><div className="mt-2">{tenantName || "YI Consultations"} · Candidate360</div></div>
    </aside>
  );
}
