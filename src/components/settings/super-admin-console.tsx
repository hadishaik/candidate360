"use client";
import { useEffect, useState } from "react";
import { Alert, Button, Form, Input, Modal, Select, Table, Tag, Tooltip, message } from "antd";
import { signOut } from "next-auth/react";
import { Activity, Building2, LogOut, RefreshCw, ShieldCheck, Users } from "lucide-react";
import type { ColumnsType } from "antd/es/table";
type TenantRow = { id: string; name: string; slug: string; status: string; plan: string; createdAt: string };
type Health = { database: string; uptimeSeconds: number; tenants: number; users: number; candidates: number; checkedAt: string };
export function SuperAdminConsole() {
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();
  const [api, messageHolder] = message.useMessage();

  const load = async () => {
    try {
      const [tenantResponse, healthResponse] = await Promise.all([
        fetch("/api/super-admin/tenants", { cache: "no-store" }),
        fetch("/api/super-admin/health", { cache: "no-store" }),
      ]);
      const [tenantData, healthData] = await Promise.all([
        tenantResponse.json(),
        healthResponse.json(),
      ]);
      if (!tenantResponse.ok) throw new Error(tenantData.error || "Unable to load tenants.");
      if (!healthResponse.ok) throw new Error(healthData.error || "Unable to load platform health.");
      setTenants(tenantData.items || []);
      setHealth(healthData);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load platform data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/super-admin/tenants", { cache: "no-store" }),
      fetch("/api/super-admin/health", { cache: "no-store" }),
    ])
      .then(async ([tenantResponse, healthResponse]) => {
        const [tenantData, healthData] = await Promise.all([
          tenantResponse.json(),
          healthResponse.json(),
        ]);
        if (!tenantResponse.ok) throw new Error(tenantData.error || "Unable to load tenants.");
        if (!healthResponse.ok) throw new Error(healthData.error || "Unable to load platform health.");
        return { tenantData, healthData };
      })
      .then(({ tenantData, healthData }) => {
        if (!active) return;
        setTenants(tenantData.items || []);
        setHealth(healthData);
        setError("");
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load platform data.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function createTenant(values: {
    name: string;
    slug: string;
    adminName: string;
    adminEmail: string;
    adminPassword: string;
  }) {
    setCreating(true);
    try {
      const response = await fetch("/api/super-admin/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to create tenant.");
      api.success("Tenant and administrator created.");
      setCreateOpen(false);
      form.resetFields();
      setLoading(true);
      await load();
    } catch (cause) {
      api.error(cause instanceof Error ? cause.message : "Unable to create tenant.");
    } finally {
      setCreating(false);
    }
  }

  async function updateTenant(row: TenantRow, plan: string) {
    try {
      const response = await fetch("/api/super-admin/tenants", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId: row.id, plan }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update tenant plan.");
      api.success("Tenant plan updated.");
      await load();
    } catch (cause) {
      api.error(cause instanceof Error ? cause.message : "Unable to update tenant plan.");
    }
  }

  async function setTenantStatus(row: TenantRow, status: string) {
    try {
      const response = await fetch("/api/super-admin/tenants", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId: row.id, status }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update tenant status.");
      api.success("Tenant status updated.");
      await load();
    } catch (cause) {
      api.error(cause instanceof Error ? cause.message : "Unable to update tenant status.");
    }
  }

  const columns: ColumnsType<TenantRow> = [
    {
      title: "Tenant",
      render: (_, row) => <div><div className="font-semibold text-xs">{row.name}</div><div className="text-[10px] text-slate-500">{row.slug}</div></div>,
    },
    {
      title: "Plan",
      render: (_, row) => <Select size="small" value={row.plan} style={{ width: 130 }} onChange={(value) => void updateTenant(row, value)} options={["FREE", "STARTER", "GROWTH", "ENTERPRISE"].map((value) => ({ label: value, value }))} />,
    },
    {
      title: "Status",
      render: (_, row) => <Tag color={row.status === "ACTIVE" ? "green" : row.status === "SUSPENDED" ? "red" : "blue"}>{row.status}</Tag>,
    },
    {
      title: "Actions",
      render: (_, row) => <Button size="small" danger={row.status !== "SUSPENDED"} onClick={() => void setTenantStatus(row, row.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED")}>{row.status === "SUSPENDED" ? "Activate" : "Suspend"}</Button>,
    },
  ];

  return (
    <main className="super-admin-layout">
      {messageHolder}
      <header className="super-admin-header">
        <div className="super-admin-brand">
          <div className="super-admin-brand-mark">YI</div>
          <div><div className="super-admin-brand-name">Candidate360</div><div className="super-admin-brand-caption">Platform administration</div></div>
        </div>
        <div className="super-admin-session">
          <span className="super-admin-session-role"><ShieldCheck size={14} /> Super Admin session</span>
          <Tooltip title="Sign out of the platform administrator account">
            <Button danger icon={<LogOut size={15} />} onClick={() => Modal.confirm({ title: "Sign out of Super Admin?", content: "You will be returned to the sign-in page. Any unsaved changes will be lost.", okText: "Sign out", cancelText: "Stay signed in", okButtonProps: { danger: true }, onOk: () => signOut({ redirectTo: "/login" }) })}>Log out</Button>
          </Tooltip>
        </div>
      </header>
      <div className="super-admin-content">
        <div className="super-admin-page-heading">
          <div><div className="page-eyebrow">PLATFORM / CONTROL CENTRE</div><h1>Platform overview</h1><p>Review tenant accounts, plan assignments and service health.</p></div>
          <Tag color="cyan" className="!m-0 !rounded-md !px-3 !py-1"><ShieldCheck size={12} className="mr-1 inline" /> Platform access</Tag>
        </div>
        {error && <Alert className="mb-4" type="error" showIcon title={error} />}
        <div className="super-admin-metrics">
          {[
            { label: "Database", value: health?.database || "—", note: "Connection status", icon: Activity },
            { label: "Tenants", value: health?.tenants ?? "—", note: "Registered workspaces", icon: Building2 },
            { label: "Users", value: health?.users ?? "—", note: "Across all tenants", icon: Users },
            { label: "Candidates", value: health?.candidates ?? "—", note: "Stored candidate records", icon: ShieldCheck },
          ].map((item) => { const Icon = item.icon; return <div key={item.label} className="surface-card super-admin-metric"><div className="super-admin-metric-top"><span>{item.label}</span><Icon size={16} /></div><div className="super-admin-metric-value">{item.value}</div><div className="super-admin-metric-note">{item.note}</div></div>; })}
        </div>
        <section className="surface-card super-admin-table-card">
          <div className="super-admin-section-heading">
            <div><h2>Tenant accounts</h2><p>Change subscription plans or suspend access to a tenant workspace.</p></div>
            <div className="super-admin-table-actions"><Button icon={<RefreshCw size={14} />} onClick={() => { setLoading(true); void load(); }} loading={loading}>Refresh</Button><Button type="primary" icon={<Building2 size={14} />} onClick={() => setCreateOpen(true)}>Create tenant</Button></div>
          </div>
          <Table rowKey="id" columns={columns} dataSource={tenants} loading={loading} pagination={{ pageSize: 10 }} />
        </section>
        <Modal title="Create tenant workspace" open={createOpen} onCancel={() => setCreateOpen(false)} onOk={() => form.submit()} confirmLoading={creating} okText="Create tenant" destroyOnHidden>
          <Form form={form} layout="vertical" onFinish={createTenant}>
            <Form.Item name="name" label="Organization name" rules={[{ required: true, min: 2 }]}><Input /></Form.Item>
            <Form.Item name="slug" label="Tenant slug" rules={[{ required: true, pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ }]}><Input placeholder="company-name" /></Form.Item>
            <div className="text-xs font-semibold mb-2">Initial tenant administrator</div>
            <Form.Item name="adminName" label="Administrator name" rules={[{ required: true, min: 2 }]}><Input /></Form.Item>
            <Form.Item name="adminEmail" label="Administrator email" rules={[{ required: true, type: "email" }]}><Input /></Form.Item>
            <Form.Item name="adminPassword" label="Temporary password" rules={[{ required: true, min: 12, pattern: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{12,}$/ }]}><Input.Password /></Form.Item>
          </Form>
        </Modal>
        <div className="super-admin-health-foot">Service uptime: {health?.uptimeSeconds ? `${Math.floor(health.uptimeSeconds / 3600)}h ${Math.floor((health.uptimeSeconds % 3600) / 60)}m` : "—"} <span>Last checked {health?.checkedAt ? new Date(health.checkedAt).toLocaleString() : "—"}</span></div>
      </div>
    </main>
  );
}
