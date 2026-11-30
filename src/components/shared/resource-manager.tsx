"use client";

import type { Role } from "@/lib/authz";

import { useCallback, useEffect, useState, useSyncExternalStore, useMemo } from "react";
import {
  Alert,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  message,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  ArrowUpRight,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";

type Field = {
  name: string;
  label: string;
  type?:
    | "text"
    | "email"
    | "number"
    | "select"
    | "tags"
    | "date"
    | "datetime-local"
    | "textarea"
    | "json";
  required?: boolean;
  options?: { label: string; value: string }[];
  sourceResource?: string;
  optionCategory?: string;
  optionLabel?: string;
  optionValue?: string;
  placeholder?: string;
  help?: string;
  min?: number;
  max?: number;
  allowedStatuses?: string[];
  allowedJourneyStatuses?: string[];
  excludeArchived?: boolean;
  displayOnly?: boolean;
  editOnly?: boolean;
  createOnly?: boolean;
  allowedRoles?: Role[];
};
type Row = { _id: string; [key: string]: unknown };

const subscribeToMountState = () => () => undefined;
const getClientMountState = () => true;
const getServerMountState = () => false;

type Props = {
  resource: string;
  title: string;
  description: string;
  fields: Field[];
  columns?: string[];
  allowCreate?: boolean;
  allowEdit?: boolean;
  allowArchive?: boolean;
  role?: Role;
  /** Adds a details link for each row. Pass a serializable path prefix, never a callback from a Server Component. */
  detailsHrefPrefix?: string;
};

function formatValue(value: unknown) {
  if (value == null || value === "") return "—";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "object") return "—";
  return String(value);
}

export function ResourceManager({
  resource,
  title,
  description,
  fields,
  columns,
  allowCreate = true,
  allowEdit = true,
  allowArchive = true,
  role = "ADMIN",
  detailsHrefPrefix,
}: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form] = Form.useForm();
  const [dynamicOptionsData, setDynamicOptionsData] = useState<
    Record<string, { label: string; value: string }[]>
  >({});
  const [optionsErrorData, setOptionsErrorData] = useState("");
  const [optionsLoadedKey, setOptionsLoadedKey] = useState("");
  const [optionsRetry, setOptionsRetry] = useState(0);
  const canEditRecords = allowCreate || allowEdit;
  const eligibleFields = useMemo(
    () => fields.filter((field) => canEditRecords && (!field.allowedRoles || field.allowedRoles.includes(role))),
    [fields, canEditRecords, role],
  );
  const optionSources = useMemo(
    () => [...new Set(eligibleFields.filter((field) => field.sourceResource).map((field) => field.sourceResource!))],
    [eligibleFields],
  );
  const optionCategories = useMemo(
    () => [...new Set(eligibleFields.filter((field) => field.optionCategory).map((field) => field.optionCategory!))],
    [eligibleFields],
  );
  const optionsRequestKey = useMemo(
    () => JSON.stringify({ resource, sources: optionSources, categories: optionCategories, role, optionsRetry }),
    [resource, optionSources, optionCategories, role, optionsRetry],
  );
  const hasOptionSources = optionSources.length > 0 || optionCategories.length > 0;
  const optionsLoading = hasOptionSources && optionsLoadedKey !== optionsRequestKey;
  const optionsError = optionsLoadedKey === optionsRequestKey ? optionsErrorData : "";
  const dynamicOptions = optionsLoadedKey === optionsRequestKey ? dynamicOptionsData : {};
  const [messageApi, contextHolder] = message.useMessage();
  const isMounted = useSyncExternalStore(
    subscribeToMountState,
    getClientMountState,
    getServerMountState,
  );

  const fetchRows = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), pageSize: "20", search });
    const response = await fetch(`/api/resources/${resource}?${params}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load records.");
    return data;
  }, [resource, page, search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchRows();
      setRows(data.items || []);
      setTotal(data.total || 0);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load records.");
    } finally {
      setLoading(false);
    }
  }, [fetchRows]);

  useEffect(() => {
    let active = true;
    fetchRows()
      .then((data) => {
        if (!active) return;
        setRows(data.items || []);
        setTotal(data.total || 0);
        setError("");
      })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load records."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [fetchRows]);

  useEffect(() => {
    if (!hasOptionSources) return;
    let active = true;
    type OptionRecord = Record<string, unknown>;
    const requests: { key: string; load: Promise<OptionRecord[]> }[] = [
      ...optionSources.map((source) => ({
        key: source,
        load: (async () => {
          const response = await fetch(
            source === "users"
              ? "/api/users"
              : source === "recruitmentUsers"
                ? "/api/recruitment/users"
                : source === "recruitmentInterviewers"
                  ? "/api/recruitment/users?role=INTERVIEWER"
                  : `/api/resources/${source}?page=1&pageSize=100`,
            { cache: "no-store" },
          );
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || `Unable to load ${source}.`);
          return (data.items || []) as OptionRecord[];
        })(),
      })),
      ...optionCategories.map((category) => ({
        key: `config:${category}`,
        load: (async () => {
          const response = await fetch(`/api/config-options?category=${encodeURIComponent(category)}`, { cache: "no-store" });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || `Unable to load ${category} options.`);
          return ((data.items || []) as OptionRecord[]).filter((item) => item.status === "ACTIVE");
        })(),
      })),
    ];
    Promise.allSettled(requests.map((request) => request.load))
      .then((results) => {
        if (!active) return;
        const sourceItems = new Map<string, OptionRecord[]>();
        const failures: string[] = [];
        results.forEach((result, index) => {
          if (result.status === "fulfilled") sourceItems.set(requests[index].key, result.value);
          else failures.push(result.reason instanceof Error ? result.reason.message : `Unable to load ${requests[index].key} options.`);
        });
        const mapped: Record<string, { label: string; value: string }[]> = {};
        for (const field of eligibleFields.filter((item) => item.sourceResource || item.optionCategory)) {
          const items = sourceItems.get(field.sourceResource || `config:${field.optionCategory}`) || [];
          mapped[field.name] = items
            .filter((item) => {
              if (field.allowedStatuses && !field.allowedStatuses.includes(String(item.status))) return false;
              if (field.allowedJourneyStatuses && !field.allowedJourneyStatuses.includes(String(item.journeyStatus))) return false;
              if (field.excludeArchived && item.status === "ARCHIVED") return false;
              return true;
            })
            .map((item) => {
              const rawValue = field.optionCategory ? (item.value ?? item.label) : field.optionValue ? item[field.optionValue] : (item.id ?? item._id);
              const rawLabel = field.optionCategory ? (item.label ?? item.value) : item[field.optionLabel || "name"] || item.fullName || item.title || item.code || item.email || item._id;
              return { label: String(rawLabel), value: rawValue == null ? "" : String(rawValue) };
            })
            .filter((item) => item.value && item.value !== "undefined");
        }
        setDynamicOptionsData(mapped);
        setOptionsErrorData(failures.length ? failures.join(" ") : "");
        setOptionsLoadedKey(optionsRequestKey);
      })
      .catch((cause) => {
        if (!active) return;
        setDynamicOptionsData({});
        setOptionsErrorData(cause instanceof Error ? cause.message : "Unable to load form options.");
        setOptionsLoadedKey(optionsRequestKey);
      });
    return () => { active = false; };
  }, [eligibleFields, hasOptionSources, optionSources, optionCategories, optionsRequestKey]);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    setModalOpen(true);
  };

  const openEdit = (record: Row) => {
    form.resetFields();
    setEditing(record);
    const values = { ...record } as Record<string, unknown>;
    for (const field of fields.filter((item) => item.type === "json")) {
      values[field.name] = JSON.stringify(record[field.name] || [], null, 2);
    }
    for (const field of fields.filter((item) => item.type === "datetime-local")) {
      const raw = record[field.name];
      if (raw) {
        const date = new Date(String(raw));
        if (Number.isFinite(date.getTime())) {
          const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
          values[field.name] = local.toISOString().slice(0, 16);
        }
      }
    }
    for (const field of fields.filter((item) => item.type === "date")) {
      const raw = record[field.name];
      if (raw) {
        const date = new Date(String(raw));
        if (Number.isFinite(date.getTime())) values[field.name] = date.toISOString().slice(0, 10);
      }
    }
    form.setFieldsValue(values);
    setModalOpen(true);
  };

  const submit = async () => {
    try {
      const values = await form.validateFields();
      for (const field of fields.filter((item) => item.type === "json")) {
        try {
          values[field.name] = JSON.parse(String(values[field.name] || "[]"));
        } catch {
          throw new Error(`${field.label} must be valid JSON.`);
        }
      }
      for (const field of fields.filter((item) => item.type === "datetime-local")) {
        const value = values[field.name];
        values[field.name] = value ? new Date(String(value)).toISOString() : "";
      }
      setSaving(true);
      const response = await fetch(
        editing
          ? `/api/resources/${resource}/${editing._id}`
          : `/api/resources/${resource}`,
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(values),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save record.");
      messageApi.success(editing ? "Changes saved." : "Record created.");
      setModalOpen(false);
      await load();
    } catch (e) {
      if (e && typeof e === "object" && "errorFields" in e) return;
      messageApi.error(
        e instanceof Error ? e.message : "Unable to save this record.",
      );
    } finally {
      setSaving(false);
    }
  };
  const archive = async (record: Row) => {
    try {
      const response = await fetch(`/api/resources/${resource}/${record._id}`, {
        method: "DELETE",
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to archive record.");
      messageApi.success("Record archived.");
      await load();
    } catch (e) {
      messageApi.error(
        e instanceof Error ? e.message : "Unable to archive record.",
      );
    }
  };

  const shownFields = columns || fields.slice(0, 5).map((field) => field.name);
  const hasDynamicFields = fields.some(
    (field) => (field.sourceResource || field.optionCategory) && (!field.allowedRoles || field.allowedRoles.includes(role)),
  );
  const requiredDynamicFields = fields.filter(
    (field) => field.required && (field.sourceResource || field.optionCategory) && (!field.allowedRoles || field.allowedRoles.includes(role)),
  );
  const requiredOptionsMissing = requiredDynamicFields.some(
    (field) => !dynamicOptions[field.name]?.length,
  );
  const requiresBatchSelection =
    (resource === "trainingSessions" || resource === "assessments") &&
    fields.some((field) => field.sourceResource === "batches");
  const hasBatchOptions = (dynamicOptions.batchId?.length || 0) > 0;
  const requiresAssignedBatch =
    requiresBatchSelection && (optionsLoading || !hasBatchOptions);
  // Optional relationship fields (for example, the responsible trainer on a batch) must
  // not prevent creating a record when their option source is temporarily unavailable.
  const createDisabled =
    requiresAssignedBatch ||
    (requiredDynamicFields.length > 0 &&
      (optionsLoading || requiredOptionsMissing));
  const batchOptionsMessage =
    role === "TRAINER"
      ? "No active or upcoming batch is assigned to your Trainer account. Ask an Admin to assign you as the responsible trainer before creating training sessions or assessments."
      : "There are no active or upcoming batches to select. Create a batch first, then return here to schedule sessions or assessments.";
  const tableColumns: ColumnsType<Row> = shownFields.map((key) => {
    const field = fields.find((item) => item.name === key);
    return {
      title: field?.label || key,
      dataIndex: key,
      key,
      render: (value: unknown) =>
        key === "status" ? (
          <Tag
            color={
              String(value).includes("ACTIVE") ||
              value === "OPEN" ||
              value === "JOINED"
                ? "success"
                : "default"
            }
          >
            {formatValue(value).replaceAll("_", " ")}
          </Tag>
        ) : (
          <span className="text-[12px] text-slate-600">
            {field?.type === "datetime-local" && value
              ? new Date(String(value)).toLocaleString()
              : field?.type === "date" && value
                ? new Date(String(value)).toLocaleDateString()
                : formatValue(value)}
          </span>
        ),
    };
  });
  if (allowEdit || allowArchive || detailsHrefPrefix)
    tableColumns.push({
      title: "Actions",
      key: "actions",
      width: 150,
      render: (_, record) => (
        <Space size={2}>
          {detailsHrefPrefix && (
            <Button
              size="small"
              type="text"
              icon={<ArrowUpRight size={14} />}
              href={`${detailsHrefPrefix}/${encodeURIComponent(record._id)}`}
              aria-label="Open details"
            />
          )}
          {allowEdit && (
            <Button
              size="small"
              type="text"
              icon={<Edit3 size={14} />}
              onClick={() => openEdit(record)}
            />
          )}
          {allowArchive && role === "ADMIN" && (
            <Popconfirm
              title="Archive this record?"
              description="It will be hidden from active views."
              onConfirm={() => archive(record)}
            >
              <Button
                danger
                size="small"
                type="text"
                icon={<Trash2 size={14} />}
              />
            </Popconfirm>
          )}
        </Space>
      ),
    });

  return (
    <>
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {allowCreate && (
          <Button
            type="primary"
            disabled={createDisabled}
            loading={hasDynamicFields && optionsLoading}
            title={
              createDisabled
                ? optionsLoading
                  ? "Loading required dropdown options…"
                  : optionsError || "Required dropdown options are unavailable."
                : undefined
            }
            icon={<Plus size={16} />}
            onClick={openCreate}
          >
            Add {title.replace(/s$/, "")}
          </Button>
        )}
      </div>
      {optionsError && (
        <Alert
          className="mb-4"
          type="warning"
          showIcon
          title="Some dropdown options could not be loaded"
          description={optionsError}
          action={
            <Button
              size="small"
              onClick={() => setOptionsRetry((value) => value + 1)}
            >
              Retry
            </Button>
          }
        />
      )}
      {requiredOptionsMissing &&
        !optionsLoading &&
        requiredDynamicFields.length > 0 &&
        !requiresAssignedBatch && (
          <Alert
            className="mb-4"
            type="info"
            showIcon
            title="Required options are not available yet"
            description="Add the required master data first, then refresh this form. For example, create a Programme before creating a batch, or add a Company before creating a job opening."
          />
        )}
      {requiresAssignedBatch && !optionsLoading && (
        <Alert
          className="mb-4"
          type="info"
          showIcon
          title={
            role === "TRAINER"
              ? "No assigned batch available"
              : "A batch is required first"
          }
          description={batchOptionsMessage}
          action={
            role === "ADMIN" ? (
              <Button size="small" href="/batches">
                Open batches
              </Button>
            ) : undefined
          }
        />
      )}
      <div className="surface-card p-4 sm:p-5">
        <div className="toolbar">
          <Input
            className="search-box"
            allowClear
            prefix={<Search size={15} className="text-slate-400" />}
            placeholder={`Search ${title.toLowerCase()}...`}
            value={search}
            onChange={(e) => {
              setLoading(true);
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <Button icon={<RefreshCw size={14} />} onClick={() => { setLoading(true); void load(); }}>
            Refresh
          </Button>
          <div className="ml-auto text-xs text-slate-400">
            {total.toLocaleString()} records
          </div>
        </div>
        {error && (
          <Alert className="mb-4" type="error" showIcon title={error} />
        )}
        <Table<Row>
          rowKey="_id"
          columns={tableColumns}
          dataSource={rows}
          loading={loading}
          size="middle"
          scroll={{ x: 760 }}
          pagination={{
            current: page,
            pageSize: 20,
            total,
            showSizeChanger: false,
            onChange: (nextPage) => { setLoading(true); setPage(nextPage); },
            showTotal: (count) => `${count} records`,
          }}
          locale={{
            emptyText: (
              <div className="table-empty-state">
                <div className="table-empty-title">
                  {requiresAssignedBatch ||
                  (role === "TRAINER" && resource === "batches")
                    ? "No assigned records yet"
                    : `No ${title.toLowerCase()} found`}
                </div>
                <div className="table-empty-description">
                  {requiresAssignedBatch ||
                  (role === "TRAINER" && resource === "batches")
                    ? "Records will appear here when an Admin assigns an active batch to your account."
                    : `Add your first ${title.toLowerCase().replace(/s$/, "")} to get started.`}
                </div>
              </div>
            ),
          }}
        />
      </div>
      {isMounted && (
        <Modal
          title={
            editing
              ? `Update ${title.replace(/s$/, "")}`
              : `Add ${title.replace(/s$/, "")}`
          }
          open={modalOpen}
          onCancel={() => setModalOpen(false)}
          onOk={submit}
          okText={editing ? "Save changes" : "Create record"}
          confirmLoading={saving}
          width={680}
          forceRender
        >
          <Form
            form={form}
            layout="vertical"
            className="pt-3"
            requiredMark={false}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
              {fields.filter((field) => !field.displayOnly && (!field.allowedRoles || field.allowedRoles.includes(role)) && !(field.editOnly && !editing) && !(field.createOnly && editing)).map((field) => (
                <Form.Item
                  key={field.name}
                  name={field.name}
                  label={field.label}
                  rules={
                    field.required
                      ? [
                          {
                            required: true,
                            message: `${field.label} is required.`,
                          },
                        ]
                      : []
                  }
                  help={field.help}
                >
                  {field.type === "select" ? (
                    <Select
                      showSearch
                      optionFilterProp="label"
                      placeholder={
                        field.placeholder ||
                        `Select ${field.label.toLowerCase()}`
                      }
                      options={
                        field.options || dynamicOptions[field.name] || []
                      }
                      allowClear
                    />
                  ) : field.type === "tags" ? (
                    <Select
                      mode="tags"
                      placeholder={field.placeholder || "Type and press Enter"}
                    />
                  ) : field.type === "number" ? (
                    <InputNumber
                      className="w-full"
                      min={field.min ?? 0}
                      max={field.max}
                      placeholder={field.placeholder}
                    />
                  ) : field.type === "textarea" ? (
                    <Input.TextArea
                      rows={3}
                      maxLength={2000}
                      placeholder={field.placeholder}
                    />
                  ) : field.type === "json" ? (
                    <Input.TextArea
                      rows={6}
                      spellCheck={false}
                      placeholder={field.placeholder || "[]"}
                    />
                  ) : (
                    <Input
                      type={
                        field.type === "date"
                          ? "date"
                          : field.type === "datetime-local"
                            ? "datetime-local"
                            : field.type === "email"
                              ? "email"
                              : "text"
                      }
                      placeholder={field.placeholder || field.label}
                    />
                  )}
                </Form.Item>
              ))}
            </div>
          </Form>
        </Modal>
      )}
    </>
  );
}
