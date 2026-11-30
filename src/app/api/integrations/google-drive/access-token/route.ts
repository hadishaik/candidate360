import { NextResponse } from "next/server";

import { requireUser, requirePermission, tenantScope } from "@/lib/authz";

import { GoogleDriveIntegration } from "@/lib/db/models";

import { decryptGoogleDriveToken } from "@/lib/security/crypto";

import { HttpError, jsonError } from "@/lib/security/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";

type GoogleDriveIntegrationRecord = {
  refreshTokenEncrypted: string;
  googleEmail: string;
  status: "CONNECTED" | "REAUTH_REQUIRED";
  scopes?: string[];
};

type GoogleRefreshResponse = {
  access_token?: string;
  expires_in?: number;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
};

export async function POST() {
  try {
    // 1. Authenticate tenant administrator.
    const user = await requireUser(["ADMIN"]);

    requirePermission(user, "settings:manage");

    // 2. Resolve tenant context.
    const tenantId = tenantScope(user).tenantId;

    // 3. Validate Google OAuth configuration.
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      throw new HttpError(
        503,
        "Google Drive OAuth credentials are not configured.",
      );
    }

    // 4. Retrieve encrypted refresh token.
    const integration = await GoogleDriveIntegration.findOne({
      tenantId,
      provider: "GOOGLE_DRIVE",
    })
      .select("+refreshTokenEncrypted")
      .lean<GoogleDriveIntegrationRecord>()
      .exec();

    if (!integration) {
      throw new HttpError(
        404,
        "Google Drive is not connected for this tenant.",
      );
    }

    if (integration.status !== "CONNECTED") {
      throw new HttpError(
        401,
        "Google Drive authorization has expired. Please reconnect.",
      );
    }

    if (!integration.refreshTokenEncrypted) {
      throw new HttpError(
        401,
        "Google Drive refresh token is missing. Please reconnect.",
      );
    }

    // 5. Verify stored permissions.
    const storedScopes = integration.scopes || [];

    if (!storedScopes.includes(DRIVE_FILE_SCOPE)) {
      await GoogleDriveIntegration.updateOne(
        {
          tenantId,
          provider: "GOOGLE_DRIVE",
        },
        {
          $set: {
            status: "REAUTH_REQUIRED",
            lastError: "Required Drive permission is missing.",
          },
        },
      );

      throw new HttpError(
        403,
        "Google Drive file permission is missing. Please reconnect and approve the required permission.",
      );
    }

    // 6. Decrypt refresh token on the server.
    const refreshToken = decryptGoogleDriveToken(
      integration.refreshTokenEncrypted,
    );

    // 7. Exchange refresh token for a short-lived access token.
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    const tokenData = (await response.json()) as GoogleRefreshResponse;

    // 8. Handle expired or revoked refresh token.
    if (!response.ok || !tokenData.access_token) {
      if (tokenData.error === "invalid_grant") {
        await GoogleDriveIntegration.updateOne(
          {
            tenantId,
            provider: "GOOGLE_DRIVE",
          },
          {
            $set: {
              status: "REAUTH_REQUIRED",
              lastError: "Google refresh token is invalid or revoked.",
            },
          },
        );

        throw new HttpError(
          401,
          "Google Drive authorization has expired or been revoked. Please reconnect your Google account.",
        );
      }

      console.error(
        "Google access token refresh failed:",
        tokenData.error || "Unknown Google OAuth error",
      );

      throw new HttpError(502, "Unable to obtain a Google Drive access token.");
    }

    // 9. Verify granted scope when Google returns it.
    const refreshedScopes = tokenData.scope
      ? tokenData.scope.split(/\s+/)
      : storedScopes;

    if (!refreshedScopes.includes(DRIVE_FILE_SCOPE)) {
      await GoogleDriveIntegration.updateOne(
        {
          tenantId,
          provider: "GOOGLE_DRIVE",
        },
        {
          $set: {
            status: "REAUTH_REQUIRED",
            lastError: "Google Drive file permission is unavailable.",
          },
        },
      );

      throw new HttpError(
        403,
        "Google Drive access permission is unavailable. Please reconnect.",
      );
    }

    const expiresIn = Number(tokenData.expires_in);

    if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new HttpError(
        502,
        "Google returned an invalid access token expiration.",
      );
    }

    // 10. Mark the connection healthy.
    await GoogleDriveIntegration.updateOne(
      {
        tenantId,
        provider: "GOOGLE_DRIVE",
      },
      {
        $set: {
          status: "CONNECTED",
          lastError: null,
        },
      },
    );

    // 11. Return ONLY the short-lived access token.
    // Never return the refresh token or client secret.
    return NextResponse.json(
      {
        accessToken: tokenData.access_token,
        tokenType: tokenData.token_type || "Bearer",
        expiresIn,
        expiresAt: Date.now() + expiresIn * 1000,
        accountEmail: integration.googleEmail,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
          Pragma: "no-cache",
          Vary: "Cookie",
        },
      },
    );
  } catch (error) {
    return jsonError(error);
  }
}
