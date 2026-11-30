"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Form, Input, InputNumber, Radio, Select, message } from "antd";
import { ArrowLeft, ArrowRight, Save } from "lucide-react";
import { getPfHistoryWarnings } from "@/lib/utils/pf-history";

const stepNames = ["Candidate details", "Education", "Employment", "EPFO / PF", "Career profile", "Review & register"];
const industryOptions = [{ label: "IT", value: "IT" }, { label: "Non-IT", value: "NON_IT" }, { label: "Semi-IT", value: "SEMI_IT" }];
const employmentOptions = [{ label: "Fresher", value: "FRESHER" }, { label: "Currently employed", value: "EMPLOYED" }, { label: "Serving notice period", value: "NOTICE_PERIOD" }, { label: "Not working", value: "NOT_WORKING" }];

type Option = { label: string; value: string };
type ConfigResponse = { items?: { category: string; label: string; value: string; status: string }[] };

type EmploymentFormRecord = { companyName?: string; startDate?: string; endDate?: string; pfDoj?: string; pfDoe?: string };

function findOverlappingPfServices(records: EmploymentFormRecord[]) {
  return getPfHistoryWarnings(records);
}

export function CandidateRegistrationForm() {
  const [form] = Form.useForm(); const router = useRouter(); const [step, setStep] = useState(0); const [saving, setSaving] = useState(false); const [error, setError] = useState(""); const [messageApi, contextHolder] = message.useMessage();
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [optionError, setOptionError] = useState("");
  const [optionsRetry, setOptionsRetry] = useState(0);
  const [programmeOptions, setProgrammeOptions] = useState<Option[]>([]);
  const [qualificationOptions, setQualificationOptions] = useState<Option[]>([]);
  const [specializationOptions, setSpecializationOptions] = useState<Option[]>([]);
  const [certificationOptions, setCertificationOptions] = useState<Option[]>([]);
  const [targetRoleOptions, setTargetRoleOptions] = useState<Option[]>([]);
  const [skillOptions, setSkillOptions] = useState<Option[]>([]);

  useEffect(() => {
    let active = true;
    async function loadOptions() {
      setLoadingOptions(true);
      try {
        const [programmeResponse, configResponse] = await Promise.all([
          fetch("/api/resources/programmes?page=1&pageSize=100", { cache: "no-store" }),
          fetch("/api/config-options", { cache: "no-store" }),
        ]);
        const [programmeData, configData] = await Promise.all([programmeResponse.json(), configResponse.json()]) as [ { items?: { _id: string; name: string; code: string; status: string }[]; error?: string }, ConfigResponse & { error?: string } ];
        if (!programmeResponse.ok) throw new Error(programmeData.error || "Unable to load programmes.");
        if (!configResponse.ok) throw new Error(configData.error || "Unable to load application dropdown options.");
        if (!active) return;
        setProgrammeOptions((programmeData.items || []).filter((item) => item.status === "ACTIVE").map((item) => ({ label: `${item.name} (${item.code})`, value: item._id })));
        const activeOptions = (category: string) => (configData.items || []).filter((item) => item.category === category && item.status === "ACTIVE").map((item) => ({ label: item.label, value: item.value }));
        setQualificationOptions(activeOptions("QUALIFICATION"));
        setSpecializationOptions(activeOptions("SPECIALIZATION"));
        setCertificationOptions(activeOptions("CERTIFICATION"));
        setTargetRoleOptions(activeOptions("TARGET_ROLE"));
        setSkillOptions(activeOptions("KEY_SKILL"));
        setOptionError("");
      } catch (cause) {
        if (active) setOptionError(cause instanceof Error ? cause.message : "Unable to load form options.");
      } finally { if (active) setLoadingOptions(false); }
    }
    void loadOptions();
    return () => { active = false; };
  }, [optionsRetry]);
  const next = async () => {
    const fields: string[][] = [
      ["fullName", "primaryEmail", "primaryPhone", "currentEmploymentStatus"],
      ["highestQualification"], [], ["pfDisclosure"], ["desiredIndustry", "targetRoles", "keySkills"], [],
    ];
    try { await form.validateFields(fields[step]); setStep((value) => Math.min(5, value + 1)); } catch { /* Ant Design highlights invalid fields. */ }
  };
  const back = () => setStep((value) => Math.max(0, value - 1));
  const submit = async () => {
    try {
      // Validate the currently rendered review step, then read every preserved field
      // from all previous wizard steps. validateFields() alone can omit unmounted steps.
      await form.validateFields();
      const values = form.getFieldsValue(true);
      setSaving(true); setError("");
      const incompleteEmployment = (values.employmentHistory || []).filter((record: Record<string, unknown>) => {
        const hasAnyValue = Boolean(record.companyName || record.designation || record.startDate || record.endDate || record.pfMemberId || record.pfDoj || record.pfDoe || record.salaryCtc || record.reasonForLeaving);
        return hasAnyValue && !(record.companyName && record.designation && record.startDate);
      });
      if (incompleteEmployment.length) throw new Error("Complete the company name, designation and start date for each employment record, or remove the empty record.");
      const payload = {
        ...values,
        certifications: values.certifications || [],
        targetRoles: values.targetRoles || [],
        keySkills: values.keySkills || [],
        education: (values.education || []).filter((record: Record<string, unknown>) => record.qualification || record.institution || record.specialization),
        employmentHistory: (values.employmentHistory || [])
          .filter((record: Record<string, unknown>) => record.companyName || record.designation || record.startDate)
          .map((record: Record<string, unknown>) => {
            if (values.pfDisclosure === "YES") return record;
            const employmentRecord = { ...record };
            delete employmentRecord.pfMemberId;
            delete employmentRecord.pfDoj;
            delete employmentRecord.pfDoe;
            return employmentRecord;
          }),
        pfUan: values.pfDisclosure === "YES" ? values.pfUan : "",
      };
      const response = await fetch("/api/resources/candidates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to register candidate.");
      messageApi.success("Candidate registered and journey created.");
      router.push(`/candidates/${data.candidateId}`); router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to register candidate."); }
    finally { setSaving(false); }
  };
  return <>
    {contextHolder}
    <div className="page-heading"><div><div className="text-[10px] text-violet-600 font-bold uppercase tracking-[1.5px] mb-2">Candidates / Registration</div><h1>Register a candidate</h1><p>Capture the candidate profile once, then track their journey across programmes and batches.</p></div><Button icon={<ArrowLeft size={15}/>} href="/candidates">Back to directory</Button></div>
    <div className="surface-card p-4 sm:p-6">
      <div className="registration-progress"><div className="registration-progress-meta"><span>Candidate profile</span><strong>{Math.round(((step + 1) / 6) * 100)}%</strong></div><div className="registration-progress-track"><span style={{ width: `${((step + 1) / 6) * 100}%` }}/></div></div>
      <div className="wizard-steps">{stepNames.map((name, index) => <div key={name} className={`wizard-step ${step === index ? "active" : step > index ? "done" : ""}`}>{step > index ? "✓ " : `${index + 1}. `}{name}</div>)}</div>
      {error && <Alert type="error" showIcon className="mb-4" title={error}/>}
      {optionError && <Alert type="warning" showIcon className="mb-4" title="Some dropdown options could not be loaded" description={optionError} action={<Button size="small" onClick={() => setOptionsRetry((value) => value + 1)}>Retry</Button>}/>}
      <Form form={form} layout="vertical" requiredMark={false} initialValues={{ totalExperienceDeclaredYears: 0, currentEmploymentStatus: "FRESHER", desiredIndustry: "IT", pfDisclosure: "NO", certifications: [], targetRoles: [], keySkills: [], education: [], employmentHistory: [] }}>
        {step === 0 && <>
          <div className="form-section"><h3>Personal and contact information</h3><div className="grid grid-cols-1 md:grid-cols-2 gap-x-4"><Form.Item name="fullName" label="Candidate full name" rules={[{ required: true, min: 2 }]}><Input placeholder="Full legal name"/></Form.Item><Form.Item name="primaryEmail" label="Primary email ID" rules={[{ required: true, type: "email" }]}><Input placeholder="candidate@email.com"/></Form.Item><Form.Item name="primaryPhone" label="Primary number" rules={[{ required: true, min: 7 }]}><Input placeholder="Mobile number"/></Form.Item><Form.Item name="currentAddress" label="Current address" className="md:col-span-2"><Input.TextArea rows={2} placeholder="Current residential address"/></Form.Item></div></div>
          <div className="form-section"><h3>Employment overview</h3><div className="grid grid-cols-1 md:grid-cols-2 gap-x-4"><Form.Item name="currentEmploymentStatus" label="Current employment status" rules={[{ required: true }]}><Select options={employmentOptions}/></Form.Item><Form.Item name="totalExperienceDeclaredYears" label="Total work experience (years)"><InputNumber className="w-full" min={0} max={60}/></Form.Item><Form.Item name="currentCompany" label="Current company"><Input placeholder="Company name"/></Form.Item><Form.Item name="currentDesignation" label="Current designation"><Input placeholder="Current role"/></Form.Item><Form.Item name="noticePeriod" label="Notice period"><Input placeholder="e.g. 30 days / Immediate"/></Form.Item><Form.Item name="lastWorkingDay" label="Last working day"><Input type="date"/></Form.Item></div><div className="text-[11px] text-slate-400">Declared experience is stored separately from the duration calculated from employment records.</div></div>
          <div className="form-section"><h3>Secondary contact details</h3><div className="grid grid-cols-1 md:grid-cols-2 gap-x-4"><Form.Item name="secondaryPhone" label="Secondary phone"><Input placeholder="Optional"/></Form.Item><Form.Item name="secondaryEmail" label="Secondary email" rules={[{ type: "email", warningOnly: true }]}><Input placeholder="Optional"/></Form.Item><Form.Item name="emergencyContactName" label="Emergency contact name"><Input placeholder="Contact person"/></Form.Item><Form.Item name="emergencyContactRelationship" label="Relationship"><Input placeholder="e.g. Parent, Spouse"/></Form.Item></div></div>
        </>}
        {step === 1 && <>
          <div className="form-section"><h3>Highest qualification</h3><div className="grid grid-cols-1 md:grid-cols-2 gap-x-4"><Form.Item name="highestQualification" label="Highest qualification" rules={[{ required: true }]}><Select showSearch optionFilterProp="label" loading={loadingOptions} options={qualificationOptions} placeholder="Select qualification"/></Form.Item><Form.Item name="specialization" label="Specialisation / stream"><Select showSearch allowClear optionFilterProp="label" loading={loadingOptions} options={specializationOptions} placeholder="Select specialisation"/></Form.Item><Form.Item name="institution" label="University / institution"><Input placeholder="Institution name"/></Form.Item><Form.Item name="yearPassedOut" label="Year passed out"><InputNumber className="w-full" min={1950} max={2100}/></Form.Item><Form.Item name="cgpaPercentage" label="CGPA / percentage"><Input placeholder="e.g. 8.2 CGPA / 78%"/></Form.Item><Form.Item name="certifications" label="Additional certifications" className="md:col-span-2"><Select mode="multiple" showSearch optionFilterProp="label" loading={loadingOptions} options={certificationOptions} placeholder="Select certificates from application configuration"/></Form.Item></div></div>
          <Form.List name="education">{(items, { add, remove }) => <div className="form-section"><div className="flex items-center justify-between mb-3"><h3 className="!mb-0">Additional education records</h3><Button size="small" onClick={() => add({})}>+ Add qualification</Button></div><div className="space-y-3">{items.map((field) => <div key={field.key} className="grid grid-cols-1 md:grid-cols-5 gap-2 items-end p-3 rounded-xl bg-slate-50"><Form.Item {...field} name={[field.name, "qualification"]} label="Qualification" className="!mb-0"><Select showSearch optionFilterProp="label" options={qualificationOptions}/></Form.Item><Form.Item {...field} name={[field.name, "specialization"]} label="Specialisation" className="!mb-0"><Select showSearch allowClear optionFilterProp="label" options={specializationOptions}/></Form.Item><Form.Item {...field} name={[field.name, "institution"]} label="Institution" className="!mb-0"><Input placeholder="College / university"/></Form.Item><Form.Item {...field} name={[field.name, "year"]} label="Year" className="!mb-0"><InputNumber className="w-full"/></Form.Item><Button danger type="text" onClick={() => remove(field.name)}>Remove</Button></div>)}</div></div>}</Form.List>
        </>}
        {step === 2 && <Form.List name="employmentHistory">{(items, { add, remove }) => <div className="form-section"><div className="flex items-center justify-between mb-4"><div><h3 className="!mb-1">Employment history</h3><div className="text-[11px] text-slate-400">Add each employer separately. PF service details are recorded in the next step against the same employer, so employment and PF dates can be checked together.</div></div><Button size="small" onClick={() => add({ companyName: "", designation: "", startDate: "", endDate: "" })}>+ Add employment</Button></div><div className="space-y-3">{items.map((field) => <div key={field.key} className="p-4 border border-slate-100 rounded-xl"><div className="flex items-center justify-between mb-3"><span className="text-xs font-semibold">Employment record {field.name + 1}</span><Button danger size="small" type="text" onClick={() => remove(field.name)}>Remove</Button></div><div className="grid grid-cols-1 md:grid-cols-2 gap-x-3"><Form.Item {...field} name={[field.name, "companyName"]} label="Company name"><Input placeholder="Company"/></Form.Item><Form.Item {...field} name={[field.name, "designation"]} label="Designation / role"><Input placeholder="Role"/></Form.Item><Form.Item {...field} name={[field.name, "startDate"]} label="Employment start date"><Input type="date"/></Form.Item><Form.Item {...field} name={[field.name, "endDate"]} label="Employment end date (blank if current)"><Input type="date"/></Form.Item><Form.Item {...field} name={[field.name, "salaryCtc"]} label="Salary / CTC"><InputNumber className="w-full" min={0}/></Form.Item><Form.Item {...field} name={[field.name, "reasonForLeaving"]} label="Reason for leaving"><Input placeholder="Optional"/></Form.Item></div></div>)}</div></div>}</Form.List>}
        {step === 3 && <div className="form-section"><h3>EPFO / Provident Fund service history</h3><p className="text-xs text-slate-500 mb-5">Record each PF service against its employer. PF date inconsistencies and overlapping service periods are highlighted for review but will not prevent candidate registration. Never collect EPFO passwords or OTPs.</p><Form.Item name="pfDisclosure" label="Does the candidate have EPFO / PF history?" rules={[{ required: true }]}><Radio.Group options={[{ label: "Yes", value: "YES" }, { label: "No", value: "NO" }, { label: "Not sure", value: "NOT_SURE" }, { label: "Prefer not to disclose", value: "PREFER_NOT_TO_DISCLOSE" }]}/></Form.Item><Form.Item noStyle shouldUpdate>{({ getFieldValue }) => getFieldValue("pfDisclosure") === "YES" ? <div className="space-y-4"><Form.Item name="pfUan" label="UAN (optional)"><Input placeholder="Enter UAN"/></Form.Item><div><div className="text-xs font-semibold mb-2">Employer-wise PF service records</div><Form.Item noStyle shouldUpdate>{({ getFieldValue: getValues }) => { const records = (getValues("employmentHistory") || []) as EmploymentFormRecord[]; const overlaps = findOverlappingPfServices(records); return <div className="space-y-3">{records.length ? records.map((record, index) => <div key={`pf-${index}`} className="rounded-xl border border-slate-200 p-4"><div className="text-xs font-semibold">{record.companyName || `Employer ${index + 1}`}</div><div className="text-[10px] text-slate-500 mt-1">Employment period: {record.startDate || "Not entered"} – {record.endDate || "Present"}</div><div className="grid grid-cols-1 md:grid-cols-3 gap-x-3 mt-3"><Form.Item name={["employmentHistory", index, "pfMemberId"]} label="PF Member ID"><Input placeholder="Member ID"/></Form.Item><Form.Item name={["employmentHistory", index, "pfDoj"]} label="PF date of joining"><Input type="date"/></Form.Item><Form.Item name={["employmentHistory", index, "pfDoe"]} label="PF date of exit"><Input type="date"/></Form.Item></div></div>) : <Alert type="info" showIcon title="Add employer records first" description="Go back to Employment and add each employer. A separate PF record will be available for every employer."/>}{overlaps.length > 0 && <Alert type="warning" showIcon message="PF service history needs review — registration can continue" description={<><p className="mb-2">These are data-quality warnings only. You can register the candidate and review them later on the candidate profile.</p><ul className="list-disc pl-4">{overlaps.map((item) => <li key={item}>{item}</li>)}</ul></>}/>}</div>; }}</Form.Item></div><Alert type="info" showIcon title="PF identifiers are protected" description="UAN and employer-specific PF Member IDs are encrypted before storage. Only authorised administrators can view masked identifiers; trainers cannot access them."/></div> : null}</Form.Item></div>}
        {step === 4 && <>
          <div className="form-section"><h3>Career preferences</h3><div className="grid grid-cols-1 md:grid-cols-2 gap-x-4"><Form.Item name="programmeId" label="Target programme (optional)"><Select showSearch allowClear optionFilterProp="label" loading={loadingOptions} options={programmeOptions} placeholder="Select a programme"/></Form.Item><Form.Item name="desiredIndustry" label="Desired industry" rules={[{ required: true }]}><Select options={industryOptions}/></Form.Item><Form.Item name="targetRoles" label="Target job roles" rules={[{ required: true, type: "array", min: 1 }]}><Select mode="multiple" showSearch optionFilterProp="label" loading={loadingOptions} options={targetRoleOptions} placeholder="Select one or more target roles"/></Form.Item><Form.Item name="keySkills" label="Key skills" rules={[{ required: true, type: "array", min: 1 }]}><Select mode="multiple" showSearch optionFilterProp="label" loading={loadingOptions} options={skillOptions} placeholder="Select candidate skills"/></Form.Item><Form.Item name="careerPreferences" label="Career preferences" className="md:col-span-2"><Input.TextArea rows={3} placeholder="Preferred locations, role types, industry preferences..."/></Form.Item></div></div>
          <Alert className="mb-4" type="info" showIcon title="Dropdown values are managed centrally" description="Add or update qualifications, certificates, target roles and skills in Settings → App configuration. Programmes are maintained in the Programmes module."/>
          <div className="form-section"><h3>Compensation and internal notes</h3><div className="grid grid-cols-1 md:grid-cols-2 gap-x-4"><Form.Item name="currentCtc" label="Current / last drawn CTC"><InputNumber className="w-full" min={0} placeholder="Annual amount"/></Form.Item><Form.Item name="expectedCtc" label="Expected CTC"><InputNumber className="w-full" min={0} placeholder="Annual amount"/></Form.Item><Form.Item name="additionalNotes" label="Additional internal notes" className="md:col-span-2"><Input.TextArea rows={3} placeholder="Internal notes for the team. Not shared publicly."/></Form.Item></div></div>
        </>}
        {step === 5 && <div className="form-section"><h3>Review before registration</h3><p className="text-xs text-slate-500 mb-4">Confirm the details below. Candidate registration creates the candidate profile and the initial four-stage journey.</p><Form.Item noStyle shouldUpdate>{({ getFieldsValue }) => { const v = getFieldsValue(true); const summary = [{ label: "Name", value: v.fullName }, { label: "Email", value: v.primaryEmail }, { label: "Phone", value: v.primaryPhone }, { label: "Employment", value: v.currentEmploymentStatus }, { label: "Experience", value: `${v.totalExperienceDeclaredYears || 0} years declared` }, { label: "Qualification", value: v.highestQualification }, { label: "Industry", value: v.desiredIndustry }, { label: "Target roles", value: (v.targetRoles || []).join(", ") }, { label: "Skills", value: (v.keySkills || []).join(", ") }, { label: "PF disclosure", value: v.pfDisclosure }, { label: "Employment records", value: (v.employmentHistory || []).filter((x: Record<string, unknown>) => x.companyName).length }]; return <div className="detail-grid">{summary.map((item) => <div className="detail-item" key={item.label}><div className="detail-label">{item.label}</div><div className="detail-value">{item.value || "—"}</div></div>)}</div> }}</Form.Item><Alert className="mt-4" type="success" showIcon title="A new Candidate360 journey will be created automatically." description="The initial journey includes registration, training, recruitment and offer/placement stages. Progress, performance and job readiness remain separate measures."/></div>}
      </Form>
      <div className="flex items-center justify-between pt-4 border-t border-slate-100"><Button disabled={step === 0 || saving} onClick={back} icon={<ArrowLeft size={15}/>}>Previous</Button><div className="flex items-center gap-2 text-[11px] text-slate-400">Step {step + 1} of 6</div>{step < 5 ? <Button type="primary" onClick={next} disabled={(loadingOptions || Boolean(optionError)) && (step === 1 || step === 4)}>Continue <ArrowRight size={15}/></Button> : <Button type="primary" loading={saving} onClick={submit} icon={<Save size={15}/>}>Register candidate</Button>}</div>
    </div>
  </>;
}
