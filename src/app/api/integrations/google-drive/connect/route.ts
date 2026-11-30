import { NextResponse } from "next/server"

import { requireUser, requirePermission, tenantScope } from "@/lib/authz";

import { jsonError } from "@/lib/security/http";

import {
  createGoogleOAuthState,
  getGoogleDriveOAuthConfig,
  getGoogleDriveScopes,
} from "@/lib/integrations/google-drive-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // Authenticate the requesting administrator.
    const user = await requireUser(["ADMIN"]);

    // Verify settings management permission.
    requirePermission(user, "settings:manage");

    // Resolve the authenticated tenant.
    const tenantId = tenantScope(user).tenantId.toString();

    // Validate OAuth environment configuration.
    const config = getGoogleDriveOAuthConfig();

    // Generate signed, tenant-bound OAuth state.
    const { state, cookieValue } = createGoogleOAuthState(user.id, tenantId);

    // Construct Google's authorization URL.
    const googleUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");

    googleUrl.searchParams.set("client_id", config.clientId);
    googleUrl.searchParams.set("redirect_uri", config.redirectUri);
    googleUrl.searchParams.set("response_type", "code");

    googleUrl.searchParams.set("scope", getGoogleDriveScopes().join(" "));

    googleUrl.searchParams.set("access_type", "offline");
    googleUrl.searchParams.set("prompt", "consent");
    googleUrl.searchParams.set("include_granted_scopes", "true");
    googleUrl.searchParams.set("state", state);

    // Redirect administrator to Google authorization.
    const response = NextResponse.redirect(googleUrl);

    // Store signed state in a secure HTTP-only cookie.
    response.cookies.set("yi_google_drive_oauth_state", cookieValue, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 10 * 60,
      path: "/api/integrations/google-drive/callback",
    });

    return response;
  } catch (error) {
    return jsonError(error);
  }
}
