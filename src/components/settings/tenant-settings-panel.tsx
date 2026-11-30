"use client";
import { useEffect, useState } from "react";
import { Alert, Button, Form, Input, Select, Space, message } from "antd";

type Values = {
  candidateStagesJson: string;
  documentRequirementsJson: string;
  name: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  footer: string;
  domain: string;
  subdomain: string;
  timezone: string;
  currency: string;
};
const defaults: Values = {
  candidateStagesJson: "[]",
  documentRequirementsJson: "[]",
  name: "",
  logoUrl: "",
  primaryColor: "#0092b8",
  secondaryColor: "#007595",
  footer: "",
  domain: "",
  subdomain: "",
  timezone: "Asia/Kolkata",
  currency: "INR",
};
export function TenantSettingsPanel() {
  const [form] = Form.useForm<Values>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [messageApi, holder] = message.useMessage();
  useEffect(() => {
    let active = true;
    fetch("/api/tenant/settings", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok)
          throw new Error(d.error || "Unable to load tenant settings.");
        const t = d.tenant || {};
        const v = {
          ...defaults,
          name: t.name || "",
          logoUrl: t.branding?.logoUrl || "",
          primaryColor: t.branding?.primaryColor || defaults.primaryColor,
          secondaryColor: t.branding?.secondaryColor || defaults.secondaryColor,
          footer: t.branding?.footer || "",
          domain: t.domain || "",
          subdomain: t.subdomain || "",
          timezone: t.timezone || defaults.timezone,
          currency: t.currency || defaults.currency,
          candidateStagesJson: JSON.stringify(
            t.configuration?.candidateStages || [],
            null,
            2,
          ),
          documentRequirementsJson: JSON.stringify(
            t.configuration?.documentRequirements || [],
            null,
            2,
          ),
        };
        if (active) form.setFieldsValue(v);
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [form]);
  async function save(values: Values) {
    setSaving(true);
    setError("");
    try {
      let candidateStages;
      let documentRequirements;
      try {
        candidateStages = JSON.parse(values.candidateStagesJson || "[]");
        documentRequirements = JSON.parse(
          values.documentRequirementsJson || "[]",
        );
      } catch {
        throw new Error(
          "Candidate stages and document requirements must contain valid JSON.",
        );
      }
      const payload: Record<string, unknown> = {
        ...values,
        candidateStages,
        documentRequirements,
      };
      delete (payload as Partial<Values>).candidateStagesJson;
      delete (payload as Partial<Values>).documentRequirementsJson;
      const r = await fetch("/api/tenant/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Unable to save tenant settings.");
      document.documentElement.style.setProperty(
        "--tenant-primary",
        values.primaryColor,
      );
      document.documentElement.style.setProperty(
        "--tenant-secondary",
        values.secondaryColor,
      );
      const shell = document.querySelector<HTMLElement>(".app-shell");
      shell?.style.setProperty("--tenant-primary", values.primaryColor);
      shell?.style.setProperty("--tenant-secondary", values.secondaryColor);
      window.dispatchEvent(new Event("tenant-branding-updated"));
      messageApi.success("Tenant settings saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save settings.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      {holder}
      <div className="max-w-4xl">
        <div className="mb-5">
          <h3 className="text-sm font-bold">Tenant identity & branding</h3>
          <p className="text-xs text-slate-500 mt-1">
            Configure your organization identity, visual theme and regional
            defaults.
          </p>
        </div>
        {error && (
          <Alert className="mb-4" type="error" showIcon title={error} />
        )}
        <Form
          form={form}
          layout="vertical"
          initialValues={defaults}
          onFinish={save}
          disabled={loading}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
            <Form.Item
              name="name"
              label="Organization name"
              rules={[{ required: true, min: 2 }]}
            >
              <Input placeholder="YI Consultations" />
            </Form.Item>
            <Form.Item name="logoUrl" label="Brand logo URL">
              <Input placeholder="https://cdn.example.com/logo.png" />
            </Form.Item>
            <Form.Item name="primaryColor" label="Primary brand color">
              <Input placeholder="#0092b8" />
            </Form.Item>
            <Form.Item name="secondaryColor" label="Secondary brand color">
              <Input placeholder="#007595" />
            </Form.Item>
            <Form.Item name="domain" label="Custom domain">
              <Input placeholder="careers.example.com" />
            </Form.Item>
            <Form.Item name="subdomain" label="Platform subdomain">
              <Space.Compact style={{ width: "100%" }}>
                <Input placeholder="your-company" />
                <Space.Addon>.candidate360.app</Space.Addon>
              </Space.Compact>
            </Form.Item>
            <Form.Item name="timezone" label="Timezone">
              <Select
                showSearch
                options={[
                  "Asia/Kolkata",
                  "UTC",
                  "Asia/Dubai",
                  "Europe/London",
                  "America/New_York",
                  "Asia/Singapore",
                ].map((value) => ({ label: value, value }))}
              />
            </Form.Item>
            <Form.Item name="currency" label="Invoice currency">
              <Select
                options={[
                  { label: "INR — Indian Rupee", value: "INR" },
                  { label: "USD — US Dollar", value: "USD" },
                  { label: "AED — UAE Dirham", value: "AED" },
                  { label: "GBP — Pound Sterling", value: "GBP" },
                  { label: "EUR — Euro", value: "EUR" },
                ]}
              />
            </Form.Item>
          </div>
          <Form.Item
            name="candidateStagesJson"
            label="Custom candidate stages (JSON)"
          >
            <Input.TextArea
              rows={5}
              spellCheck={false}
              placeholder='[{ "key": "SCREENING", "label": "Screening", "order": 1 }]'
            />
          </Form.Item>
          <Form.Item
            name="documentRequirementsJson"
            label="Candidate document requirements (JSON)"
          >
            <Input.TextArea
              rows={5}
              spellCheck={false}
              placeholder='[{ "key": "AADHAAR", "label": "Identity proof", "required": true }]'
            />
          </Form.Item>
          <Form.Item name="footer" label="Invoice / document footer">
            <Input.TextArea
              rows={3}
              maxLength={500}
              placeholder="Organization address, registration details, contact information…"
            />
          </Form.Item>
          <Space>
            <Button type="primary" htmlType="submit" loading={saving}>
              Save tenant settings
            </Button>
            <Button onClick={() => form.resetFields()}>Reset</Button>
          </Space>
        </Form>
        <div className="mt-6 rounded-xl bg-slate-50 p-4 text-xs text-slate-500">
          Logo URL management is available here. Actual binary upload requires a
          configured object-storage provider (for example S3, Cloudinary or
          Azure Blob); this project currently has no storage integration, so the
          form does not pretend to upload files.
        </div>
      </div>
    </>
  );
}
