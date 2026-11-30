"use client";

import { useState } from "react";
import { Alert, Button, Form, Input } from "antd";
import { LockKeyhole } from "lucide-react";
import { signOut } from "next-auth/react";

export default function ChangePasswordPage() {
  const [error, setError] = useState(""); const [loading, setLoading] = useState(false);
  async function submit(values: { currentPassword: string; newPassword: string; confirmPassword: string }) {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/account/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword: values.currentPassword, newPassword: values.newPassword }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to update password.");
      await signOut({ redirectTo: "/login?passwordChanged=1" });
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to update password."); setLoading(false); }
  }
  return <div className="auth-layout"><section className="auth-aside"><div className="brand" style={{ padding: 0 }}><div className="brand-mark">YI</div><div><div className="brand-name">Candidate360</div><div className="brand-sub">Account security</div></div></div><div><h1>One more step to secure your workspace.</h1><p>Your account has been issued a temporary password. Create a new password before continuing to Candidate360.</p></div><div className="text-xs text-indigo-200/70">YI Consultations · Candidate360</div></section><section className="auth-panel"><div className="auth-form"><h2>Change your password</h2><p>Use at least 12 characters with uppercase, lowercase and numbers.</p>{error && <Alert className="mb-4" type="error" showIcon title={error}/>}<Form layout="vertical" onFinish={submit} requiredMark={false}><Form.Item name="currentPassword" label="Temporary / current password" rules={[{ required: true }]}><Input.Password prefix={<LockKeyhole size={15}/>} /></Form.Item><Form.Item name="newPassword" label="New password" rules={[{ required: true, min: 12, pattern: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{12,}$/ }]}><Input.Password prefix={<LockKeyhole size={15}/>} /></Form.Item><Form.Item name="confirmPassword" label="Confirm new password" dependencies={["newPassword"]} rules={[{ required: true }, ({ getFieldValue }) => ({ validator(_, value) { return !value || getFieldValue("newPassword") === value ? Promise.resolve() : Promise.reject(new Error("Passwords do not match.")); } })]}><Input.Password prefix={<LockKeyhole size={15}/>} /></Form.Item><Button type="primary" block htmlType="submit" loading={loading}>Update password</Button></Form></div></section></div>;
}
