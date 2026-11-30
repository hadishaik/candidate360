"use client";

import { signOut } from "next-auth/react";
import { LogOut, Moon, Sun } from "lucide-react";
import { Button, Tooltip } from "antd";
import { useThemeMode } from "@/components/providers/providers";

export function Topbar({ name, email, role }: { name: string; email: string; role: string }) {
  const initials = name.split(" ").map((x) => x[0]).join("").slice(0, 2).toUpperCase();
  const { mode, toggleMode } = useThemeMode();
  return (
    <header className="topbar">
      <div className="topbar-branding">
        <div className="topbar-kicker">YI CONSULTATIONS <span>/</span> CANDIDATE360</div>
        <div className="topbar-title">Candidate and placement operations</div>
      </div>
      <div className="topbar-actions">
        <Tooltip title={`Switch to ${mode === "dark" ? "light" : "dark"} mode`}>
          <Button
            className="topbar-icon-button"
            type="text"
            aria-label={`Switch to ${mode === "dark" ? "light" : "dark"} mode`}
            icon={mode === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            onClick={toggleMode}
          />
        </Tooltip>
        <div className="user-chip" title={email}>
          <div className="user-avatar">{initials}</div>
          <div className="topbar-user-meta">
            <div className="topbar-user-name">{name}</div>
            <div className="topbar-user-role">{role === "ADMIN" ? "Tenant administrator" : role.replaceAll("_", " ")}</div>
          </div>
        </div>
        <Tooltip title="Sign out">
          <Button
            className="topbar-icon-button signout-button"
            type="text"
            aria-label="Sign out"
            icon={<LogOut size={18} />}
            onClick={() => signOut({ redirectTo: "/login" })}
          />
        </Tooltip>
      </div>
    </header>
  );
}
