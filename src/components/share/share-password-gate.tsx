"use client";
import { useState } from "react";
import { Alert, Button, Input } from "antd";
import { formatShareDate } from "@/lib/utils/date";

type Progress = {
  candidateName: string;
  currentStage: string;
  completion: number;
  status: string;
  targetRole: string;
  programmeName?: string | null;
  assessmentScores?: {
    title: string;
    score: number;
    maxScore?: number | null;
    category: string;
  }[];
  tenantName?: string;
  attendanceHistory?: {
    sessionId: string;
    sessionTitle: string;
    topic?: string | null;
    sessionDate?: string | null;
    startTime?: string | null;
    endTime?: string | null;
    mode?: string | null;
    status: string;
    remarks: string;
    recordedAt?: string | null;
  }[];
  branding?: {
    logoUrl?: string;
    primaryColor?: string;
    secondaryColor?: string;
    footer?: string;
  } | null;
};
export function SharePasswordGate({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [data, setData] = useState<Progress | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [profile, setProfile] = useState({
    fullName: "",
    primaryPhone: "",
    secondaryPhone: "",
    secondaryEmail: "",
    currentAddress: "",
    emergencyContactName: "",
    emergencyContactRelationship: "",
  });
  const [saving, setSaving] = useState(false);
  async function unlock() {
    setLoading(true);
    setError("");
    try {
      const r = await fetch(`/api/public/share/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Unable to open link.");
      setData(d.data);
      setProfile((p) => ({ ...p, fullName: d.data.candidateName }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to open link.");
    } finally {
      setLoading(false);
    }
  }
  async function save() {
    setSaving(true);
    setError("");
    try {
      const r = await fetch(`/api/public/share/${token}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...profile, password }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Unable to update profile.");
      setError("Profile updated successfully.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update profile.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <main
      className="min-h-screen grid place-items-center p-5 bg-slate-50"
      style={{
        background: `linear-gradient(180deg,${data?.branding?.primaryColor || "#f1efff"}22 0,#f8fafc 360px)`,
      }}
    >
      <section className="surface-card p-7 w-full max-w-xl">
        <div
          className="brand-mark mb-4"
          style={
            data?.branding?.logoUrl
              ? {
                  backgroundImage: `url("${data.branding.logoUrl}")`,
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                }
              : undefined
          }
        >
          {data?.branding?.logoUrl ? "" : "YI"}
        </div>
        {!data ? (
          <>
            <h1 className="text-xl font-bold">
              Password-protected candidate portal
            </h1>
            <p className="text-sm text-slate-500 mt-2 mb-5">
              Enter the password shared with you to access your journey and
              profile.
            </p>
            <Input.Password
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Share link password"
              onPressEnter={() => void unlock()}
            />
            <Button
              className="mt-3"
              type="primary"
              block
              loading={loading}
              onClick={() => void unlock()}
            >
              Continue securely
            </Button>
          </>
        ) : (
          <>
            <h1 className="text-xl font-bold">Welcome, {data.candidateName}</h1>
            <p className="text-sm text-slate-500 mt-2">
              Journey: {data.currentStage} · {data.completion}% complete
            </p>
            <div className="mt-5 rounded-xl bg-slate-50 p-4">
              <div className="text-xs font-bold mb-3">
                Update your contact information
              </div>
              <div className="grid gap-3">
                <Input
                  value={profile.fullName}
                  placeholder="Full name"
                  onChange={(e) =>
                    setProfile({ ...profile, fullName: e.target.value })
                  }
                />
                <Input
                  value={profile.primaryPhone}
                  placeholder="Primary phone"
                  onChange={(e) =>
                    setProfile({ ...profile, primaryPhone: e.target.value })
                  }
                />
                <Input
                  value={profile.secondaryPhone}
                  placeholder="Secondary phone"
                  onChange={(e) =>
                    setProfile({ ...profile, secondaryPhone: e.target.value })
                  }
                />
                <Input
                  value={profile.secondaryEmail}
                  placeholder="Secondary email"
                  onChange={(e) =>
                    setProfile({ ...profile, secondaryEmail: e.target.value })
                  }
                />
                <Input
                  value={profile.currentAddress}
                  placeholder="Current address"
                  onChange={(e) =>
                    setProfile({ ...profile, currentAddress: e.target.value })
                  }
                />
                <Input
                  value={profile.emergencyContactName}
                  placeholder="Emergency contact name"
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      emergencyContactName: e.target.value,
                    })
                  }
                />
                <Input
                  value={profile.emergencyContactRelationship}
                  placeholder="Relationship"
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      emergencyContactRelationship: e.target.value,
                    })
                  }
                />
              </div>
              <Button
                type="primary"
                className="mt-3"
                loading={saving}
                onClick={() => void save()}
              >
                Save profile updates
              </Button>
            </div>
            {data.assessmentScores?.length ? (
              <div className="mt-4 rounded-xl border border-slate-200 p-4">
                <div className="text-xs font-bold mb-3">Assessment results</div>
                {data.assessmentScores.map((item, index) => (
                  <div
                    key={`${item.title}-${index}`}
                    className="flex justify-between py-2 text-xs border-b last:border-0 border-slate-100"
                  >
                    <span>{item.title}</span>
                    <b>
                      {item.score} / {item.maxScore ?? "—"}
                    </b>
                  </div>
                ))}
              </div>
            ) : null}

            {data.attendanceHistory?.length ? (
              <div className="mt-5 rounded-xl border border-slate-200 p-4">
                <div className="text-sm font-bold">
                  Training attendance & trainer remarks
                </div>

                <p className="text-xs text-slate-500 mt-1">
                  Your trainer&apos;s attendance records and feedback.
                </p>

                <div className="mt-4 space-y-3">
                  {data.attendanceHistory.map((entry) => {
                    const statusClass =
                      entry.status === "PRESENT"
                        ? "status-green"
                        : entry.status === "LATE"
                          ? "status-amber"
                          : entry.status === "ABSENT"
                            ? "status-red"
                            : "status-gray";

                    return (
                      <div
                        key={entry.sessionId}
                        className="rounded-lg bg-slate-50 p-3"
                      >
                        <div className="flex justify-between gap-2">
                          <div className="text-xs font-semibold">
                            {entry.sessionTitle}
                          </div>

                          <span className={`status-pill ${statusClass}`}>
                            {entry.status.replaceAll("_", " ")}
                          </span>
                        </div>

                        {entry.topic && (
                          <div className="text-[11px] text-slate-500 mt-1">
                            {entry.topic}
                          </div>
                        )}

                        <div className="text-[10px] text-slate-400 mt-2">
                         {formatShareDate(entry.sessionDate)}
                        </div>

                        <div className="mt-3 border-t border-slate-200 pt-3">
                          <div className="text-[10px] font-bold uppercase text-slate-500">
                            Trainer remarks
                          </div>

                          <p className="text-xs text-slate-700 mt-2 whitespace-pre-wrap">
                            {entry.remarks ||
                              "No trainer remarks were added for this session."}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </>
        )}
        {error && (
          <Alert
            className="mt-4"
            type={error.includes("successfully") ? "success" : "error"}
            showIcon
            title={error}
          />
        )}
        <p className="text-[10px] text-slate-400 mt-5">
          {data?.branding?.footer ||
            `${data?.tenantName || "YI Candidate360"} · Secure self-service portal`}
        </p>
      </section>
    </main>
  );
}
