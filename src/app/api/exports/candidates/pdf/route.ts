import { NextResponse } from "next/server";
import { requireUser, requirePermission } from "@/lib/authz";
import { jsonError } from "@/lib/security/http";
import { audit } from "@/lib/services/audit";
import { getBatchCandidateExportData } from "@/lib/services/batch-candidate-export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function pdfEscape(value: unknown): string {
  return String(value ?? "")
    .replace(/[^\x20-\x7E]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .slice(0, 140);
}

// Create a multi-page PDF, with a maximum of 42 lines per page.
function createPdf(lines: string[]): Buffer {
  const pageSize = 42;
  const pages: string[][] = [];

  for (let i = 0; i < lines.length; i += pageSize) {
    pages.push(lines.slice(i, i + pageSize));
  }

  if (!pages.length) pages.push(["No candidate records found."]);

  const pageObjectIds = pages.map((_, index) => 4 + index * 2);

  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];

  pages.forEach((pageLines, index) => {
    const pageObjectId = 4 + index * 2;
    const contentObjectId = pageObjectId + 1;

    const commands = [
      "BT",
      "/F1 9 Tf",
      "40 755 Td",
      ...pageLines.map((line, lineIndex) =>
        `${lineIndex ? "0 -17 Td\n" : ""}(${pdfEscape(line)}) Tj`,
      ),
      "ET",
    ].join("\n");

    const stream = Buffer.from(commands, "ascii");

    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjectId} 0 R >>`,
    );

    objects.push(
      `<< /Length ${stream.length} >>\nstream\n${commands}\nendstream`,
    );
  });

  let pdf = "%PDF-1.4\n";
  const offsets = [0];

  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "ascii"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });

  const xref = Buffer.byteLength(pdf, "ascii");

  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";

  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  pdf += `startxref\n${xref}\n%%EOF`;

  return Buffer.from(pdf, "ascii");
}

function createBatchSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "batch";
}

export async function GET(request: Request) {
  try {
    const user = await requireUser(["ADMIN", "RECRUITER"]);

    requirePermission(user, "candidates:export");

    const url = new URL(request.url);
    const batchId = url.searchParams.get("batchId") || "";
    const search = url.searchParams.get("search")?.trim().slice(0, 80) || "";

    const {
      batch,
      candidates,
      journeyByCandidate,
    } = await getBatchCandidateExportData(
      batchId,
      user.tenantId,
      search,
    );

    const batchName = String(batch.name || batch.code || "Batch");

    const lines = [
      "YI Candidate360 - Candidate Report",
      `Batch: ${batchName}`,
      `Batch Code: ${batch.code || "N/A"}`,
      `Tenant: ${user.tenantId}`,
      `Generated: ${new Date().toLocaleString()}`,
      `Records: ${candidates.length}`,
      "",
      "NAME | EMAIL | PHONE | INDUSTRY | JOURNEY STAGE | STATUS",
      ...candidates.map((candidate) => {
        const journey = journeyByCandidate.get(
          String(candidate._id),
        );

        return [
          candidate.fullName,
          candidate.primaryEmail,
          candidate.primaryPhone,
          candidate.desiredIndustry,
          journey?.currentStage,
          candidate.status,
        ].map(pdfEscape).join(" | ");
      }),
    ];

    const pdf = createPdf(lines);

    await audit({
      tenantId: user.tenantId,
      actorId: user.id,
      action: "EXPORT_CANDIDATES_PDF",
      entityType: "candidate",
      summary: `Exported ${candidates.length} candidates from batch ${batchName} to PDF.`,
      metadata: {
        batchId: String(batch._id),
        batchName,
        count: candidates.length,
      },
    });

    const batchSlug = createBatchSlug(
      String(batch.code || batch.name || "batch"),
    );

    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="yi-candidate360-${batchSlug}-${new Date().toISOString().slice(0, 10)}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}