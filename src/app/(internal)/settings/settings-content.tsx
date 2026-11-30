"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Table,
  Tabs,
  Tag,
  Select,
  message,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  Plus,
  UserRoundPlus,
  Users,
  Palette,
  Gauge,
  Cloud,
} from "lucide-react";
import { AppConfigManager } from "@/components/settings/app-config-manager";
import { TenantSettingsPanel } from "@/components/settings/tenant-settings-panel";
import { TenantUsagePanel } from "@/components/settings/tenant-usage-panel";
import { GoogleDriveIntegrationPanel } from "@/components/settings/google-drive-integration-panel";

type Trainer = {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  lastLoginAt?: string;
};

function UserManagement() {
  const [rows, setRows] = useState<Trainer[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form] = Form.useForm();
  const [messageApi, contextHolder] = message.useMessage();

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/users", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to load team members.");
      setRows(data.items || []);
      setError("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to load team members.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/users", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load team members.");
        return data;
      })
      .then((data) => { if (active) { setRows(data.items || []); setError(""); } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load team members."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function create(values: {
    name: string;
    email: string;
    password: string;
    role: "RECRUITER" | "TRAINER" | "INTERVIEWER";
  }) {
    setSaving(true);
    try {
      const response = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to create team member.");
      messageApi.success("Team account created.");
      setLoading(true);
      setOpen(false);
      form.resetFields();
      await load();
    } catch (cause) {
      messageApi.error(
        cause instanceof Error
          ? cause.message
          : "Unable to create team member.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function setStatus(id: string, status: string) {
    const response = await fetch(`/api/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const data = await response.json();
    if (!response.ok) {
      messageApi.error(data.error || "Unable to update user.");
      return;
    }
    messageApi.success("Team member status updated.");
    setLoading(true);
    await load();
  }

  const columns: ColumnsType<Trainer> = [
    {
      title: "Team member",
      key: "name",
      render: (_, row) => (
        <div>
          <div className="text-xs font-semibold">{row.name}</div>
          <div className="text-[10px] text-slate-500">{row.email}</div>
        </div>
      ),
    },
    {
      title: "Role",
      dataIndex: "role",
      render: (value) => <Tag color="blue">{value}</Tag>,
    },
    {
      title: "Status",
      dataIndex: "status",
      render: (value) => (
        <Tag color={value === "ACTIVE" ? "success" : "error"}>{value}</Tag>
      ),
    },
    {
      title: "Last login",
      dataIndex: "lastLoginAt",
      render: (value) => (
        <span className="text-[11px] text-slate-500">
          {value ? new Date(value).toLocaleString() : "Never"}
        </span>
      ),
    },
    {
      title: "Actions",
      key: "actions",
      render: (_, row) =>
        row.status === "ACTIVE" ? (
          <Popconfirm
            title="Suspend this trainer?"
            description="They will lose access immediately."
            onConfirm={() => void setStatus(row.id, "SUSPENDED")}
          >
            <Button size="small" danger>
              Suspend
            </Button>
          </Popconfirm>
        ) : (
          <Button size="small" onClick={() => void setStatus(row.id, "ACTIVE")}>
            Reactivate
          </Button>
        ),
    },
  ];

  return (
    <>
      {contextHolder}
      <div className="page-heading">
        <div>
          <h2 className="section-heading">Team accounts</h2>
          <p>
            Create and manage tenant users with role-specific permissions.
            Candidate access remains link-based in this release.
          </p>
        </div>
        <Button
          type="primary"
          icon={<Plus size={15} />}
          onClick={() => setOpen(true)}
        >
          Add team member
        </Button>
      </div>
      {error && <Alert className="mb-4" type="error" showIcon title={error} />}
      <div className="surface-card p-4 sm:p-5">
        <div className="flex items-center gap-2 mb-4">
          <UserRoundPlus size={18} className="text-violet-600" />
          <div className="text-sm font-bold">Team members</div>
          <div className="ml-auto text-xs text-slate-400">
            {rows.length} accounts
          </div>
        </div>
        <Table
          rowKey="id"
          columns={columns}
          dataSource={rows}
          loading={loading}
          pagination={{ pageSize: 10 }}
        />
      </div>
      <Modal
        title="Create team account"
        open={open}
        onCancel={() => setOpen(false)}
        footer={null}
        destroyOnHidden
      >
        <p className="text-xs text-slate-500 mb-4">
          Team members are created by an administrator. Share the temporary
          password securely and ask the team member to change it after first
          sign-in.
        </p>
        <Form
          form={form}
          layout="vertical"
          initialValues={{ role: "TRAINER" }}
          onFinish={create}
        >
          <Form.Item
            name="name"
            label="Full name"
            rules={[{ required: true, min: 2 }]}
          >
            <Input autoComplete="name" />
          </Form.Item>
          <Form.Item
            name="email"
            label="Email"
            rules={[{ required: true, type: "email" }]}
          >
            <Input autoComplete="email" />
          </Form.Item>
          <Form.Item name="role" label="Role" rules={[{ required: true }]}>
            <Select
              options={[
                { label: "Recruiter", value: "RECRUITER" },
                { label: "Trainer", value: "TRAINER" },
                { label: "Interviewer", value: "INTERVIEWER" },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="password"
            label="Temporary password"
            rules={[
              {
                required: true,
                min: 12,
                pattern: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{12,}$/,
                message:
                  "Use 12+ characters with uppercase, lowercase and a number.",
              },
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={saving}>
            Create team member
          </Button>
        </Form>
      </Modal>
    </>
  );
}

export default function SettingsPage() {
  const [active, setActive] = useState("users");
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="page-eyebrow">WORKSPACE ADMINISTRATION</div>
          <h1>Settings</h1>
          <p>
            Manage team access and the reusable content that powers Candidate360
            forms.
          </p>
        </div>
      </div>
      <div className="surface-card settings-tabs-shell">
        <Tabs
          activeKey={active}
          onChange={setActive}
          items={[
            {
              key: "users",
              label: (
                <span className="settings-tab-label">
                  <Users size={15} /> Team management
                </span>
              ),
              children: (
                <div className="settings-tab-panel">
                  <UserManagement />
                </div>
              ),
            },
            {
              key: "usage",
              label: (
                <span className="settings-tab-label">
                  <Gauge size={15} /> Plan & usage
                </span>
              ),
              children: (
                <div className="settings-tab-panel">
                  <TenantUsagePanel />
                </div>
              ),
            },
            {
              key: "tenant",
              label: (
                <span className="settings-tab-label">
                  <Palette size={15} /> Tenant branding
                </span>
              ),
              children: (
                <div className="settings-tab-panel">
                  <TenantSettingsPanel />
                </div>
              ),
            },
            {
              key: "integrations",
              label: (
                <span className="settings-tab-label">
                  <Cloud size={15} />
                  Integrations
                </span>
              ),
              children: (
                <div className="settings-tab-panel">
                  <GoogleDriveIntegrationPanel />
                </div>
              ),
            },
            {
              key: "config",
              label: (
                <span className="settings-tab-label">
                  <Plus size={15} /> App configuration
                </span>
              ),
              children: (
                <div className="settings-tab-panel">
                  <AppConfigManager />
                </div>
              ),
            },
          ]}
        />
      </div>
    </>
  );
}
