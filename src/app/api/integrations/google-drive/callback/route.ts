import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";

import { requireUser, requirePermission, tenantScope } from "@/lib/authz";

import { GoogleDriveIntegration } from "@/lib/db/models";

import { encryptGoogleDriveToken } from "@/lib/security/crypto";

import { HttpError } from "@/lib/security/http";
import { audit } from "@/lib/services/audit";

import {
  getGoogleDriveOAuthConfig,
  getGoogleDriveScopes,
  verifyGoogleOAuthState,
} from "@/lib/integrations/google-drive-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATE_COOKIE = "yi_google_drive_oauth_state";

type GoogleTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
};

type GoogleIdentity = {
  sub?: string;
  email?: string;
  email_verified?: boolean;
};

type ExistingGoogleDriveIntegration = {
  googleSubject: string;
  refreshTokenEncrypted: string;
};

function redirectToSettings(request: NextRequest, status: string) {
  const url = new URL("/settings", request.url);

  url.searchParams.set("googleDrive", status);

  const response = NextResponse.redirect(url);

  response.cookies.set(STATE_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/api/integrations/google-drive/callback",
  });

  return response;
}

export async function GET(request: NextRequest) {
  try {
    // 1. Authenticate administrator.
    const user = await requireUser(["ADMIN"]);

    requirePermission(user, "settings:manage");

    // 2. Resolve authenticated tenant.
    const tenantId = tenantScope(user).tenantId;

    // 3. Read OAuth callback parameters.
    const returnedState = request.nextUrl.searchParams.get("state") || "";

    const code = request.nextUrl.searchParams.get("code") || "";

    const providerError = request.nextUrl.searchParams.get("error");

    const cookieValue = request.cookies.get(STATE_COOKIE)?.value;

    // 4. Validate signed OAuth state.
    if (
      !cookieValue ||
      !returnedState ||
      !verifyGoogleOAuthState(
        cookieValue,
        returnedState,
        user.id,
        tenantId.toString(),
      )
    ) {
      return redirectToSettings(request, "invalid_state");
    }

    if (providerError) {
      return redirectToSettings(request, "cancelled");
    }

    if (!code) {
      throw new HttpError(400, "Google authorization code is missing.");
    }

    const config = getGoogleDriveOAuthConfig();

    // 5. Exchange authorization code for Google tokens.
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
      }),
      cache: "no-store",
    });

    const tokenData = (await tokenResponse.json()) as GoogleTokenResponse;

    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error(
        "Google token exchange failed:",
        tokenData.error || "Unknown OAuth error",
      );

      throw new HttpError(
        502,
        "Google authorization failed. Please reconnect Google Drive.",
      );
    }

    // 6. Validate granted Drive permission.
    // OAuth may omit scope when it is identical to the requested scope.
    const grantedScopes = (
      tokenData.scope || getGoogleDriveScopes().join(" ")
    ).split(/\s+/);

    const driveScope = "https://www.googleapis.com/auth/drive.file";

    if (!grantedScopes.includes(driveScope)) {
      throw new HttpError(
        403,
        "Google Drive file access permission was not granted.",
      );
    }

    // 7. Verify the connected Google account.
    const identityResponse = await fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
        },
        cache: "no-store",
      },
    );

    if (!identityResponse.ok) {
      throw new HttpError(
        502,
        "Unable to verify the connected Google account.",
      );
    }

    const identity = (await identityResponse.json()) as GoogleIdentity;

    if (!identity.sub || !identity.email || identity.email_verified !== true) {
      throw new HttpError(
        502,
        "Google returned an invalid or unverified account identity.",
      );
    }

    // 8. Check existing tenant integration.
    const existingIntegration = await GoogleDriveIntegration.findOne({
      tenantId,
      provider: "GOOGLE_DRIVE",
    })
      .select("+refreshTokenEncrypted")
      .lean<ExistingGoogleDriveIntegration>()
      .exec();

    // Never silently replace a different connected account.
    if (
      existingIntegration &&
      existingIntegration.googleSubject !== identity.sub
    ) {
      return redirectToSettings(request, "account_conflict");
    }

    // Google generally returns a refresh token on the first
    // offline authorization. During reconnection it may omit it.
    // Preserve the existing token only for the same Google account.
    let refreshTokenEncrypted: string;

    if (tokenData.refresh_token) {
      refreshTokenEncrypted = encryptGoogleDriveToken(tokenData.refresh_token);
    } else if (existingIntegration?.refreshTokenEncrypted) {
      refreshTokenEncrypted = existingIntegration.refreshTokenEncrypted;
    } else {
      throw new HttpError(
        502,
        "Google did not return an offline refresh token. Revoke the previous Candidate360 authorization and connect again.",
      );
    }

    // 9. Persist encrypted credentials.
    await GoogleDriveIntegration.findOneAndUpdate(
      {
        tenantId,
        provider: "GOOGLE_DRIVE",
      },
      {
        $set: {
          googleEmail: identity.email.toLowerCase(),
          googleSubject: identity.sub,
          refreshTokenEncrypted,
          scopes: grantedScopes,
          status: "CONNECTED",
          connectedBy: new Types.ObjectId(user.id),
          connectedAt: new Date(),
          lastError: null,
        },
        $setOnInsert: {
          provider: "GOOGLE_DRIVE",
        },
      },
      {
        upsert: true,
        new: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    );

    // 10. Audit successful connection.
    await audit({
      tenantId: user.tenantId,
      actorId: user.id,
      action: "GOOGLE_DRIVE_CONNECTED",
      entityType: "integration",
      summary: `Connected Google Drive account ${identity.email}.`,
      metadata: {
        provider: "GOOGLE_DRIVE",
        googleEmail: identity.email,
      },
    });

    return redirectToSettings(request, "connected");
  } catch (error) {
    console.error(
      "Google Drive OAuth callback failed:",
      error instanceof Error ? error.message : "Unknown error",
    );

    return redirectToSettings(request, "error");
  }
}
