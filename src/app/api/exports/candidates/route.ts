import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { requireUser, requirePermission } from "@/lib/authz";
import { audit } from "@/lib/services/audit";
import { jsonError } from "@/lib/security/http";
import { getBatchCandidateExportData } from "@/lib/services/batch-candidate-export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Prevent Excel formula injection.
function safeCell(value: unknown): string | number | boolean | Date {
  if (value instanceof Date) return value;

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  const text = value == null ? "" : String(value);

  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function createBatchSlug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "batch"
  );
}

function csvQuote(value: unknown): string {
  const text = String(value ?? "");

  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;

  return `"${safe.replace(/"/g, '""')}"`;
}

export async function GET(request: Request) {
  try {
    // 1. Authentication and permissions
    const user = await requireUser(["ADMIN", "RECRUITER"]);

    requirePermission(user, "candidates:export");

    // 2. Read query parameters
    const url = new URL(request.url);

    const batchId = url.searchParams.get("batchId") || "";

    const search = url.searchParams.get("search")?.trim().slice(0, 80) || "";

    const format = url.searchParams.get("format") || "xlsx";

    if (!["xlsx", "csv"].includes(format)) {
      return NextResponse.json(
        { error: "Unsupported export format." },
        { status: 400 },
      );
    }

    // 3. Retrieve candidates belonging to the selected batch.
    // Tenant isolation is enforced inside the shared service.
    const { batch, candidates, journeyByCandidate } =
      await getBatchCandidateExportData(batchId, user.tenantId, search);

    const batchName = String(batch.name || batch.code || "Batch");

    const batchSlug = createBatchSlug(
      String(batch.code || batch.name || "batch"),
    );

    const date = new Date().toISOString().slice(0, 10);

    // 4. CSV EXPORT
    if (format === "csv") {
      const headers = [
        "Candidate ID",
        "Batch",
        "Full Name",
        "Email",
        "Phone",
        "Industry",
        "Target Roles",
        "Experience",
        "Qualification",
        "Journey Stage",
        "Journey Completion",
        "Status",
      ];

      const rows = candidates.map((candidate) => {
        const journey = journeyByCandidate.get(String(candidate._id));

        return [
          candidate._id,
          batchName,
          candidate.fullName,
          candidate.primaryEmail,
          candidate.primaryPhone,
          candidate.desiredIndustry,
          (candidate.targetRoles || []).join("; "),
          candidate.totalExperienceCalculatedYears,
          candidate.highestQualification,
          journey?.currentStage,
          journey?.journeyCompletionPercentage,
          candidate.status,
        ];
      });

      const csv = [headers, ...rows]
        .map((row) => row.map(csvQuote).join(","))
        .join("\r\n");

      await audit({
        tenantId: user.tenantId,
        actorId: user.id,
        action: "EXPORT_CANDIDATES_CSV",
        entityType: "candidate",
        summary: `Exported ${candidates.length} candidates from batch ${batchName} to CSV.`,
        metadata: {
          batchId: String(batch._id),
          batchName,
          count: candidates.length,
        },
      });

      return new NextResponse(`\uFEFF${csv}`, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="yi-candidate360-${batchSlug}-${date}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    // 5. EXCEL EXPORT
    const workbook = new ExcelJS.Workbook();

    workbook.creator = "YI Candidate360";
    workbook.created = new Date();

    const sheet = workbook.addWorksheet("Candidates");

    sheet.columns = [
      { header: "Candidate ID", key: "id", width: 26 },
      { header: "Batch", key: "batch", width: 28 },
      { header: "Full Name", key: "name", width: 28 },
      { header: "Email", key: "email", width: 32 },
      { header: "Phone", key: "phone", width: 18 },
      { header: "Industry", key: "industry", width: 16 },
      { header: "Target Roles", key: "roles", width: 34 },
      { header: "Experience (Declared)", key: "declared", width: 22 },
      { header: "Experience (Calculated)", key: "calculated", width: 24 },
      { header: "Employment Status", key: "employment", width: 20 },
      { header: "Qualification", key: "qualification", width: 26 },
      { header: "Journey Stage", key: "stage", width: 32 },
      { header: "Journey Completion %", key: "completion", width: 22 },
      { header: "Candidate Status", key: "status", width: 18 },
    ];

    for (const candidate of candidates) {
      const journey = journeyByCandidate.get(String(candidate._id));

      sheet.addRow({
        id: candidate._id.toString(),
        batch: safeCell(batchName),
        name: safeCell(candidate.fullName),
        email: safeCell(candidate.primaryEmail),
        phone: safeCell(candidate.primaryPhone),
        industry: safeCell(candidate.desiredIndustry),
        roles: safeCell((candidate.targetRoles || []).join(", ")),
        declared: safeCell(candidate.totalExperienceDeclaredYears),
        calculated: safeCell(candidate.totalExperienceCalculatedYears),
        employment: safeCell(candidate.currentEmploymentStatus),
        qualification: safeCell(candidate.highestQualification),
        stage: safeCell(journey?.currentStage),
        completion: safeCell(journey?.journeyCompletionPercentage),
        status: safeCell(candidate.status),
      });
    }

    // 6. EMPLOYMENT HISTORY
    const employmentSheet = workbook.addWorksheet("Employment History");

    employmentSheet.columns = [
      { header: "Candidate ID", key: "candidateId", width: 26 },
      { header: "Candidate", key: "candidate", width: 28 },
      { header: "Company", key: "company", width: 28 },
      { header: "Designation", key: "designation", width: 28 },
      { header: "Start Date", key: "start", width: 16 },
      { header: "End Date", key: "end", width: 16 },
      { header: "PF DOJ", key: "pfDoj", width: 16 },
      { header: "PF DOE", key: "pfDoe", width: 16 },
      {
        header: "Duration (calculated)",
        key: "duration",
        width: 22,
      },
    ];

    for (const candidate of candidates) {
      for (const job of candidate.employmentHistory || []) {
        employmentSheet.addRow({
          candidateId: candidate._id.toString(),
          candidate: safeCell(candidate.fullName),
          company: safeCell(job.companyName),
          designation: safeCell(job.designation),
          start: safeCell(job.startDate),
          end: safeCell(job.endDate),
          pfDoj: safeCell(job.pfDoj),
          pfDoe: safeCell(job.pfDoe),
          duration: "See employment dates",
        });
      }
    }

    // 7. EXCEL FORMATTING
    for (const ws of [sheet, employmentSheet]) {
      ws.getRow(1).font = {
        bold: true,
        color: { argb: "FFFFFFFF" },
      };

      ws.getRow(1).fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF171A3A" },
      };

      ws.views = [
        {
          state: "frozen",
          ySplit: 1,
        },
      ];

      ws.autoFilter = {
        from: { row: 1, column: 1 },
        to: {
          row: 1,
          column: ws.columnCount,
        },
      };
    }

    // 8. GENERATE EXCEL FILE
    const buffer = await workbook.xlsx.writeBuffer();

    // 9. AUDIT LOG
    await audit({
      tenantId: user.tenantId,
      actorId: user.id,
      action: "EXPORT_CANDIDATES_XLSX",
      entityType: "candidate",
      summary: `Exported ${candidates.length} candidates from batch ${batchName} to Excel.`,
      metadata: {
        batchId: String(batch._id),
        batchName,
        count: candidates.length,
      },
    });

    // 10. DOWNLOAD
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="yi-candidate360-${batchSlug}-${date}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
