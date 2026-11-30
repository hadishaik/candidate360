"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Form, Input, Spin } from "antd";
import { LockKeyhole, Mail, UserRound } from "lucide-react";

export default function SetupPage() {
  const router = useRouter();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => { fetch("/api/setup", { cache: "no-store" }).then((r) => r.json()).then((data) => setAvailable(Boolean(data.setupRequired))).catch(() => setAvailable(false)); }, []);
  async function submit(values: { name: string; email: string; password: string }) {
    setError(""); setLoading(true);
    try {
      const response = await fetch("/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to create administrator.");
      router.replace("/login");
    } catch (e) { setError(e instanceof Error ? e.message : "Setup failed."); }
    finally { setLoading(false); }
  }
  if (available === null) return <div className="min-h-screen grid place-items-center"><Spin size="large"/></div>;
  return <div className="auth-layout"><section className="auth-aside"><div className="brand" style={{ padding: 0 }}><div className="brand-mark">YI</div><div><div className="brand-name">Candidate360</div><div className="brand-sub">Initial workspace setup</div></div></div><div><div className="status-pill" style={{ background: "#ffffff18", color: "#d9d6ff" }}>SECURE WORKSPACE BOOTSTRAP</div><h1>Start with a secure administrator account.</h1><p>This one-time setup is available only while the database has no user accounts. Admin and Trainer accounts are created internally.</p></div><div className="text-xs text-indigo-200/70">YI Consultations · Candidate360</div></section><section className="auth-panel"><div className="auth-form"><div className="text-[11px] uppercase tracking-[1.4px] text-slate-400 font-bold">One-time setup</div><h2 className="mt-2">Create administrator</h2><p>Use a unique password with at least 12 characters, including uppercase, lowercase and numbers.</p>
    {!available ? <Alert type="info" showIcon title="Setup is already complete." description="Sign in with an existing administrator or trainer account." action={<Button type="link" href="/login">Go to login</Button>}/> : <>
      {error && <Alert className="mb-4" type="error" showIcon title={error}/>}
      <Form layout="vertical" requiredMark={false} onFinish={submit} size="large">
        <Form.Item label="Administrator name" name="name" rules={[{ required: true, min: 2 }]}><Input prefix={<UserRound size={16}/>} placeholder="Your name"/></Form.Item>
        <Form.Item label="Email address" name="email" rules={[{ required: true, type: "email" }]}><Input prefix={<Mail size={16}/>} placeholder="admin@example.com"/></Form.Item>
        <Form.Item label="Password" name="password" rules={[{ required: true, min: 12, pattern: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{12,}$/ , message: "Use 12+ characters with uppercase, lowercase and a number." }]}><Input.Password prefix={<LockKeyhole size={16}/>} placeholder="Create a strong password"/></Form.Item>
        <Button type="primary" block htmlType="submit" loading={loading}>Create administrator</Button>
      </Form></>}
  </div></section></div>;
}
