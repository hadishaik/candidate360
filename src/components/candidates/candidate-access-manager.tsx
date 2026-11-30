"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Button,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  message,
} from "antd";
import { ShieldCheck, UserPlus } from "lucide-react";

type Trainer = { id: string; name: string; email: string };
type Grant = {
  id: string;
  userId: string;
  reason: string;
  grantedAt: string;
  expiresAt?: string | null;
};

export function CandidateAccessManager({
  candidateId,
  candidateName,
}: {
  candidateId: string;
  candidateName: string;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [trainers, setTrainers] = useState<Trainer[]>([]);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [trainerId, setTrainerId] = useState<string>();
  const [reason, setReason] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [error, setError] = useState("");
  const [messageApi, contextHolder] = message.useMessage();

  const load = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/candidates/${candidateId}/access-grants`,
        { cache: "no-store" },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to load Trainer access.");
      setTrainers(data.trainers || []);
      setGrants(data.grants || []);
      setError("");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to load Trainer access.",
      );
    } finally {
      setLoading(false);
    }
  }, [candidateId]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch(`/api/candidates/${candidateId}/access-grants`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Unable to load Trainer access.");
        return data;
      })
      .then((data) => {
        if (!active) return;
        setTrainers(data.trainers || []);
        setGrants(data.grants || []);
        setError("");
      })
      .catch((cause) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : "Unable to load Trainer access.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, candidateId]);

  async function grantAccess() {
    if (!trainerId) {
      messageApi.warning("Select a Trainer.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(
        `/api/candidates/${candidateId}/access-grants`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: trainerId,
            reason,
            ...(expiresAt
              ? { expiresAt: new Date(expiresAt).toISOString() }
              : {}),
          }),
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to grant access.");
      setTrainerId(undefined);
      setReason("");
      setExpiresAt("");
      messageApi.success("Trainer access granted.");
      await load();
    } catch (cause) {
      messageApi.error(
        cause instanceof Error ? cause.message : "Unable to grant access.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function revoke(grantId: string) {
    try {
      const response = await fetch(
        `/api/candidates/${candidateId}/access-grants/${grantId}`,
        { method: "DELETE" },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to revoke access.");
      messageApi.success("Trainer access revoked.");
      await load();
    } catch (cause) {
      messageApi.error(
        cause instanceof Error ? cause.message : "Unable to revoke access.",
      );
    }
  }

  return (
    <>
      {contextHolder}
      <Button
        icon={<ShieldCheck size={15} />}
        onClick={() => {
          setLoading(true);
          setOpen(true);
        }}
      >
        Trainer access
      </Button>
      <Modal
        title={`Trainer access · ${candidateName}`}
        open={open}
        onCancel={() => setOpen(false)}
        footer={null}
        width={680}
        destroyOnHidden
      >
        <p className="text-xs text-slate-500 mb-4">
          This grants the selected Trainer access to this candidate outside
          their assigned batches. Access is tenant-scoped, audited and
          revocable.
        </p>
        {error && (
          <Alert className="mb-3" type="error" showIcon title={error} />
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="Select active Trainer"
            value={trainerId}
            onChange={setTrainerId}
            options={trainers.map((trainer) => ({
              value: trainer.id,
              label: `${trainer.name} · ${trainer.email}`,
            }))}
          />
          <Input
            type="datetime-local"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
            placeholder="Optional expiry"
          />
        </div>
        <Input.TextArea
          rows={2}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Reason for granting access (recommended)"
          className="mb-3"
        />
        <div className="flex justify-end mb-4">
          <Button
            type="primary"
            icon={<UserPlus size={14} />}
            loading={saving}
            onClick={() => void grantAccess()}
          >
            Grant access
          </Button>
        </div>
        <Table<Grant>
          rowKey="id"
          size="small"
          loading={loading}
          pagination={false}
          dataSource={grants}
          columns={[
            {
              title: "Trainer",
              render: (_, grant) => {
                const trainer = trainers.find(
                  (item) => item.id === grant.userId,
                );
                return (
                  <div>
                    <div className="text-xs font-semibold">
                      {trainer?.name || "Trainer"}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {trainer?.email || grant.userId}
                    </div>
                  </div>
                );
              },
            },
            {
              title: "Reason",
              dataIndex: "reason",
              render: (value) => (
                <span className="text-xs">{value || "—"}</span>
              ),
            },
            {
              title: "Expiry",
              dataIndex: "expiresAt",
              render: (value) => (
                <Tag>
                  {value ? new Date(value).toLocaleString() : "No expiry"}
                </Tag>
              ),
            },
            {
              title: "Action",
              render: (_, grant) => (
                <Popconfirm
                  title="Revoke this Trainer's access?"
                  onConfirm={() => void revoke(grant.id)}
                >
                  <Button danger size="small">
                    Revoke
                  </Button>
                </Popconfirm>
              ),
            },
          ]}
        />
        <Space className="mt-3">
          <span className="text-[10px] text-slate-400">
            Changes take effect on the next API request.
          </span>
        </Space>
      </Modal>
    </>
  );
}
