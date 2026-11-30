"use client";

import { Form, Input, Button, Alert } from "antd";
import { LockKeyhole, Mail, Sparkles } from "lucide-react";
import { signIn } from "next-auth/react";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function onFinish(values: { email: string; password: string }) {
    setLoading(true); setError("");
    const result = await signIn("credentials", { email: values.email, password: values.password, redirect: false, redirectTo: "/dashboard" });
    setLoading(false);
    if (result?.error) setError("The email or password is incorrect, or the account is inactive.");
    else router.replace("/dashboard");
  }
  return <div className="auth-layout">
    <section className="auth-aside"><div className="brand" style={{ padding: 0 }}><div className="brand-mark">YI</div><div><div className="brand-name">Candidate360</div><div className="brand-sub">Talent journey suite</div></div></div><div><div className="status-pill" style={{ background: "#ffffff18", color: "#d9d6ff" }}><Sparkles size={12}/> ONE CONNECTED CANDIDATE JOURNEY</div><h1>Every candidate.<br/>Every milestone.<br/><span style={{ color: "#aaa2ff" }}>One clear journey.</span></h1><p>Manage candidate registration, training, assessments, recruitment and placement from a single, connected workspace.</p></div><div className="text-xs text-indigo-200/70">YI Consultations · Candidate360</div></section>
    <section className="auth-panel"><div className="auth-form"><div className="mb-8"><div className="text-[11px] uppercase tracking-[1.4px] text-slate-400 font-bold">Welcome back</div><h2 className="mt-2">Sign in to your workspace</h2><p>Use the account created by your Candidate360 administrator.</p></div>
      {error && <Alert className="mb-5" type="error" showIcon title={error}/>}
      <Form layout="vertical" requiredMark={false} onFinish={onFinish} size="large">
        <Form.Item label="Work email" name="email" rules={[{ required: true, type: "email", message: "Enter a valid email address." }]}><Input prefix={<Mail size={16} className="text-slate-400"/>} placeholder="you@company.com" autoComplete="username"/></Form.Item>
        <Form.Item label="Password" name="password" rules={[{ required: true, message: "Enter your password." }]}><Input.Password prefix={<LockKeyhole size={16} className="text-slate-400"/>} placeholder="Enter your password" autoComplete="current-password"/></Form.Item>
        <Button type="primary" htmlType="submit" block loading={loading} className="mt-2">Sign in</Button>
      </Form><div className="mt-7 text-center text-[11px] text-slate-400">Access is provisioned by an administrator. Self-registration is disabled.</div>
    </div></section>
  </div>;
}
