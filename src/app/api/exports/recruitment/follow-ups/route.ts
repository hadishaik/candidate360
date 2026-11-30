import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import ExcelJS from "exceljs";
import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { HttpError, jsonError } from "@/lib/security/http";
import { getTrainerCandidateJourneyIds } from "@/lib/services/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseRangeDate(value: string, label: string, isEnd = false): Date {
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T${isEnd ? "23:59:59.999" : "00:00:00.000"}Z`
    : value;
  const parsed = new Date(normalized);
  if (!Number.isFinite(parsed.getTime())) throw new HttpError(400, `${label} is invalid.`);
  return parsed;
}

function csvCell(value: unknown) {
  let text = value == null ? "" : value instanceof Date ? value.toISOString() : String(value);
  // Prevent spreadsheet formula execution when a report is opened in Excel/Sheets.
  if (/^[\u0000-\u0020]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET(request: Request) {
  try {
    await ensureIndexes();
    const user = await requireUser(["ADMIN", "RECRUITER", "TRAINER"]);
    const url = new URL(request.url);
    const format = url.searchParams.get("format") || "xlsx";
    const bucket = url.searchParams.get("bucket") || "all";
    if (!["xlsx", "csv"].includes(format)) throw new HttpError(400, "Unsupported export format.");
    if (!["overdue", "upcoming", "completed", "cancelled", "all"].includes(bucket)) throw new HttpError(400, "Invalid follow-up filter.");

    const tenantId = new ObjectId(user.tenantId);
    const now = new Date();
    const filter: Record<string, unknown> = { tenantId };
    if (bucket === "overdue") Object.assign(filter, { status: "SCHEDULED", scheduledAt: { $lt: now } });
    if (bucket === "upcoming") Object.assign(filter, { status: "SCHEDULED", scheduledAt: { $gte: now } });
    if (bucket === "completed") filter.status = "COMPLETED";
    if (bucket === "cancelled") filter.status = "CANCELLED";

    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    if (from || to) {
      const range: Record<string, Date> = {};
      const startDate = from ? parseRangeDate(from, "Start date") : undefined;
      const endDate = to ? parseRangeDate(to, "End date", true) : undefined;
      if (startDate && endDate && startDate.getTime() > endDate.getTime())
        throw new HttpError(400, "Start date cannot be after end date.");
      if (startDate) range.$gte = startDate;
      if (endDate) range.$lte = endDate;
      filter.scheduledAt = { ...(filter.scheduledAt as object || {}), ...range };
    }

    const batchFilter = url.searchParams.get("batchId");
    if (batchFilter) {
      if (!ObjectId.isValid(batchFilter)) throw new HttpError(400, "Invalid batch ID.");
      filter.batchId = new ObjectId(batchFilter);
    }

    const ownerFilter = url.searchParams.get("ownerId");
    if (ownerFilter) {
      if (!ObjectId.isValid(ownerFilter)) throw new HttpError(400, "Invalid owner ID.");
      filter.ownerId = new ObjectId(ownerFilter);
    }
    if (user.role === "TRAINER") {
      const journeyIds = await getTrainerCandidateJourneyIds(user);
      if (!journeyIds.length) throw new HttpError(404, "No follow-ups are available for this trainer.");
      filter.candidateJourneyId = { $in: journeyIds };
    }

    const db = await getDb();
    const rows = await db.collection("recruitmentFollowUps").find(filter)
      .sort({ scheduledAt: -1, createdAt: -1 }).limit(10000).toArray();
    const appIds = [...new Set(rows.map((row) => String(row.applicationId)))].filter(ObjectId.isValid).map((id) => new ObjectId(id));
    const journeyIds = [...new Set(rows.map((row) => String(row.candidateJourneyId)))].filter(ObjectId.isValid).map((id) => new ObjectId(id));
    const userIds = [...new Set(rows.flatMap((row) => [row.ownerId, row.responsibleTrainerId, row.createdBy, row.completedBy, row.cancelledBy]
      .filter((value) => value instanceof ObjectId).map((value) => String(value))))].map((id) => new ObjectId(id));
    const batchIds = [...new Set(rows.map((row) => String(row.batchId || "")))].filter(ObjectId.isValid).map((id) => new ObjectId(id));
    const [applications, journeys, users, batches] = await Promise.all([
      appIds.length ? db.collection("applications").find({ tenantId, _id: { $in: appIds } }, { projection: { candidateId: 1, status: 1, batchId: 1 } }).toArray() : Promise.resolve([]),
      journeyIds.length ? db.collection("candidateJourneys").find({ tenantId, _id: { $in: journeyIds } }, { projection: { candidateId: 1 } }).toArray() : Promise.resolve([]),
      userIds.length ? db.collection("users").find({ tenantId, _id: { $in: userIds } }, { projection: { name: 1 } }).toArray() : Promise.resolve([]),
      batchIds.length ? db.collection("batches").find({ tenantId, _id: { $in: batchIds } }, { projection: { name: 1, code: 1, responsibleTrainerId: 1 } }).toArray() : Promise.resolve([]),
    ]);
    const appById = new Map(applications.map((item) => [String(item._id), item]));
    const journeyById = new Map(journeys.map((item) => [String(item._id), item]));
    const userById = new Map(users.map((item) => [String(item._id), item.name]));
    const batchById = new Map(batches.map((item) => [String(item._id), item]));
    const candidateIdStrings = [...new Set(rows.map((row) => {
      const app = appById.get(String(row.applicationId));
      const journey = journeyById.get(String(row.candidateJourneyId));
      return String(app?.candidateId || row.candidateId || journey?.candidateId || "");
    }))].filter(ObjectId.isValid);
    const candidateIds = candidateIdStrings.map((id) => new ObjectId(id));
    const candidates = candidateIds.length ? await db.collection("candidates").find(
      { tenantId, _id: { $in: candidateIds } },
      { projection: { fullName: 1, primaryEmail: 1, primaryPhone: 1 } },
    ).toArray() : [];
    const candidateById = new Map(candidates.map((item) => [String(item._id), item]));

    const reportRows = rows.map((row) => {
      const app = appById.get(String(row.applicationId));
      const journey = journeyById.get(String(row.candidateJourneyId));
      const candidateId = String(app?.candidateId || row.candidateId || journey?.candidateId || "");
      const candidate = candidateById.get(candidateId);
      const userName = (id: unknown, fallback: string) => id ? userById.get(String(id)) || fallback : "—";
      return {
        "Candidate": candidate?.fullName || "Candidate",
        "Candidate Email": candidate?.primaryEmail || "",
        "Candidate Phone": candidate?.primaryPhone || "",
        "Batch": row.batchName || batchById.get(String(row.batchId || app?.batchId || ""))?.name || "Unassigned batch",
        "Batch Code": row.batchCode || batchById.get(String(row.batchId || app?.batchId || ""))?.code || "",
        "Responsible Trainer": userName(row.responsibleTrainerId || batchById.get(String(row.batchId || app?.batchId || ""))?.responsibleTrainerId, "Unassigned"),
        "Company": row.companyName || "Company",
        "Role": row.roleTitle || "Role",
        "Application Status at Follow-up": row.applicationStatusSnapshot || "APPLIED",
        "Current Application Status": app?.status || row.applicationStatusSnapshot || "APPLIED",
        "Follow-up Status": row.status || "SCHEDULED",
        "Scheduled At": row.scheduledAt || "",
        "Completed At": row.completedAt || "",
        "Channel": row.channel || "",
        "Contact Person": row.contactPerson || "",
        "Outcome": row.outcome || "",
        "Progress Update": row.progressUpdate || "",
        "Notes": row.notes || "",
        "Assigned Owner": userName(row.ownerId, "Inactive user"),
        "Scheduled By": userName(row.createdBy, "Former user"),
        "Completed By": userName(row.completedBy, "Former user"),
        "Cancelled By": userName(row.cancelledBy, "Former user"),
        "Cancellation Reason": row.cancelReason || "",
        "Created At": row.createdAt || "",
      };
    });
    const search = (url.searchParams.get("search") || "").trim().toLocaleLowerCase();
    const filteredReportRows = search
      ? reportRows.filter((row) => Object.values(row).join(" ").toLocaleLowerCase().includes(search))
      : reportRows;
    const columns = Object.keys(filteredReportRows[0] || {
      "Candidate": "", "Candidate Email": "", "Candidate Phone": "", "Batch": "", "Batch Code": "", "Responsible Trainer": "", "Company": "", "Role": "",
      "Application Status at Follow-up": "", "Current Application Status": "", "Follow-up Status": "", "Scheduled At": "", "Completed At": "",
      "Channel": "", "Contact Person": "", "Outcome": "", "Progress Update": "", "Notes": "",
      "Assigned Owner": "", "Scheduled By": "", "Completed By": "", "Cancelled By": "",
      "Cancellation Reason": "", "Created At": "",
    });
    const fileDate = new Date().toISOString().slice(0, 10);

    if (format === "csv") {
      const csv = [columns.map(csvCell).join(","), ...filteredReportRows.map((row) => columns.map((column) => csvCell(row[column as keyof typeof row])).join(","))].join("\r\n");
      return new NextResponse(`\uFEFF${csv}`, { headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="yi-candidate360-follow-ups-${fileDate}.csv"`,
        "Cache-Control": "no-store",
      } });
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "YI Candidate360";
    workbook.created = new Date();
    const sheet = workbook.addWorksheet("Follow-up Report");
    sheet.columns = columns.map((header) => ({ header, key: header, width: header === "Notes" || header === "Progress Update" || header === "Cancellation Reason" ? 38 : header.includes("At") ? 22 : 20 }));
    filteredReportRows.forEach((row) => sheet.addRow(row));
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.autoFilter = { from: "A1", to: `${String.fromCharCode(64 + columns.length)}1` };
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF172554" } };
    sheet.getRow(1).height = 24;
    sheet.eachRow((row, rowNumber) => { if (rowNumber > 1) row.alignment = { vertical: "top", wrapText: true }; });
    const buffer = await workbook.xlsx.writeBuffer();
    return new NextResponse(new Uint8Array(buffer), { headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="yi-candidate360-follow-ups-${fileDate}.xlsx"`,
      "Cache-Control": "no-store",
    } });
  } catch (error) { return jsonError(error); }
}
