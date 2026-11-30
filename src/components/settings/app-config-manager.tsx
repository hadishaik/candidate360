"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Form, Input, Modal, Popconfirm, Select, Table, Tag, message } from "antd";
import type { ColumnsType } from "antd/es/table";
import { CheckCircle2, Plus, RotateCcw, ToggleLeft, ToggleRight } from "lucide-react";
import { APP_CONFIG_CATEGORIES, type AppConfigCategory } from "@/lib/config/options";

type ConfigOption = { id: string; category: AppConfigCategory; label: string; value: string; status: "ACTIVE" | "INACTIVE"; isDefault: boolean };

export function AppConfigManager() {
  const [category, setCategory] = useState<AppConfigCategory>("TARGET_ROLE");
  const [items, setItems] = useState<ConfigOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingOptionId, setUpdatingOptionId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ConfigOption | null>(null);
  const [form] = Form.useForm<{ label: string }>();
  const [messageApi, contextHolder] = message.useMessage();
  const categoryMeta = APP_CONFIG_CATEGORIES.find((item) => item.value === category)!;

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/config-options?category=${category}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load application options.");
      setItems(data.items || []);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load application options.");
    } finally { setLoading(false); }
  }, [category]);

  useEffect(() => {
    let active = true;
    fetch(`/api/config-options?category=${category}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load application options.");
        return data;
      })
      .then((data) => { if (active) { setItems(data.items || []); setError(""); } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load application options."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [category]);

  function openCreate() { setEditing(null); form.resetFields(); setOpen(true); }
  function openEdit(option: ConfigOption) { setEditing(option); form.setFieldsValue({ label: option.label }); setOpen(true); }

  async function save() {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const response = await fetch(editing ? `/api/config-options/${editing.id}` : "/api/config-options", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing ? values : { ...values, category }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save option.");
      messageApi.success(editing ? "Option updated." : "Option added.");
      setOpen(false);
      form.resetFields();
      await load();
    } catch (cause) {
      if (cause && typeof cause === "object" && "errorFields" in cause) return;
      messageApi.error(cause instanceof Error ? cause.message : "Unable to save option.");
    } finally { setSaving(false); }
  }

  async function toggleStatus(option: ConfigOption) {
    setUpdatingOptionId(option.id);
    try {
      const response = await fetch(`/api/config-options/${option.id}`, {
        method: option.status === "ACTIVE" ? "DELETE" : "PATCH",
        ...(option.status === "INACTIVE" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "ACTIVE" }) } : {}),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update option.");
      messageApi.success(option.status === "ACTIVE" ? "Option disabled. Existing candidate records are unchanged." : "Option activated.");
      await load();
    } catch (cause) {
      messageApi.error(cause instanceof Error ? cause.message : "Unable to update option.");
    } finally { setUpdatingOptionId(null); }
  }

  const columns: ColumnsType<ConfigOption> = [
    { title: "Option", dataIndex: "label", key: "label", render: (value: string, row) => <div className="config-option-name"><span>{value}</span>{row.isDefault && <Tag>Default</Tag>}</div> },
    { title: "Status", dataIndex: "status", key: "status", width: 130, render: (value) => <Tag color={value === "ACTIVE" ? "success" : "default"}>{value}</Tag> },
    { title: "Actions", key: "actions", width: 160, render: (_, row) => <div className="table-actions"><Button size="small" disabled={row.isDefault} title={row.isDefault ? "Default options cannot be renamed" : "Edit option"} onClick={() => openEdit(row)}>Edit</Button><Popconfirm title={row.status === "ACTIVE" ? "Disable this option?" : "Activate this option?"} description="This affects future selections only; previously saved candidate data is retained." onConfirm={() => void toggleStatus(row)}><Button size="small" type="text" loading={updatingOptionId === row.id} icon={row.status === "ACTIVE" ? <ToggleRight size={16}/> : <ToggleLeft size={16}/>} aria-label={row.status === "ACTIVE" ? "Disable option" : "Activate option"}/></Popconfirm></div> },
  ];

  return <div className="config-manager">
    {contextHolder}
    <div className="config-manager-heading">
      <div>
        <div className="config-eyebrow"><CheckCircle2 size={14}/> APPLICATION MASTER DATA</div>
        <h2>Application configuration</h2>
        <p>Manage reusable dropdown values used across candidate registration and profile forms. Programmes are managed separately in the Programmes module.</p>
      </div>
      <Button type="primary" icon={<Plus size={15}/>} onClick={openCreate}>Add option</Button>
    </div>
    <div className="config-category-strip">
      <Select value={category} onChange={setCategory} options={APP_CONFIG_CATEGORIES.map((item) => ({ value: item.value, label: item.label }))} className="config-category-select" />
      <div className="config-category-description">{categoryMeta.description}</div>
    </div>
    {error && <Alert className="mb-4" type="error" showIcon title={error} action={<Button size="small" icon={<RotateCcw size={13}/>} onClick={() => void load()}>Retry</Button>}/>}
    <div className="surface-card config-options-card">
      <div className="config-options-toolbar"><div><div className="config-options-title">{categoryMeta.label}</div><div className="config-options-subtitle">{items.filter((item) => item.status === "ACTIVE").length} active · {items.length} total</div></div><Button icon={<RotateCcw size={14}/>} onClick={() => void load()}>Refresh</Button></div>
      <Table<ConfigOption> rowKey="id" columns={columns} dataSource={items} loading={loading} pagination={{ pageSize: 10, showSizeChanger: false }} locale={{ emptyText: "No options available." }}/>
    </div>
    <Modal title={editing ? `Edit ${categoryMeta.label.toLowerCase()} option` : `Add to ${categoryMeta.label.toLowerCase()}`} open={open} onCancel={() => setOpen(false)} onOk={() => void save()} confirmLoading={saving} okText={editing ? "Save changes" : "Add option"} destroyOnHidden>
      <Form form={form} layout="vertical" requiredMark={false} className="pt-3">
        <Form.Item name="label" label="Display name" rules={[{ required: true, min: 2, max: 120, whitespace: true }]}>
          <Input autoFocus maxLength={120} placeholder={`Enter ${categoryMeta.label.toLowerCase()} name`}/>
        </Form.Item>
        <div className="config-form-note">Disabled options are hidden from new selections but remain unchanged in existing candidate records.</div>
      </Form>
    </Modal>
  </div>;
}
