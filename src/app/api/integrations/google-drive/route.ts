import { NextResponse } from "next/server";

import { requireUser, requirePermission, tenantScope } from "@/lib/authz";

import { GoogleDriveIntegration } from "@/lib/db/models";
import { jsonError } from "@/lib/security/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type GoogleDriveStatusRecord = {
  googleEmail: string;
  status: "CONNECTED" | "REAUTH_REQUIRED";
  connectedAt?: Date | null;
};

export async function GET() {
  try {
    // 1. Authenticate the tenant administrator.
    const user = await requireUser(["ADMIN"]);

    requirePermission(user, "settings:manage");

    // 2. Resolve the authenticated tenant.
    const tenantId = tenantScope(user).tenantId;

    // 3. Retrieve only non-sensitive connection information.
    const integration = await GoogleDriveIntegration.findOne({
      tenantId,
      provider: "GOOGLE_DRIVE",
    })
      .select("googleEmail status connectedAt")
      .lean<GoogleDriveStatusRecord>()
      .exec();

    // 4. Return connection status without exposing credentials.
    return NextResponse.json(
      {
        connected: integration?.status === "CONNECTED",

        accountEmail: integration?.googleEmail || null,

        status: integration?.status || "DISCONNECTED",

        connectedAt: integration?.connectedAt || null,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    return jsonError(error);
  }
}
