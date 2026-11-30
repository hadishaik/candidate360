
import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

import { HttpError } from "@/lib/security/http";

const GOOGLE_DRIVE_SCOPE =
  "https://www.googleapis.com/auth/drive.file";

const STATE_MAX_AGE_MS = 10 * 60 * 1000;

type GoogleOAuthStatePayload = {
  state: string;
  userId: string;
  tenantId: string;
  createdAt: number;
};

export function getGoogleDriveOAuthConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  const authSecret = process.env.AUTH_SECRET;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new HttpError(
      503,
      "Google Drive OAuth is not configured. Check GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI.",
    );
  }

  if (!authSecret) {
    throw new HttpError(
      503,
      "AUTH_SECRET is not configured.",
    );
  }

  let redirectUrl: URL;

  try {
    redirectUrl = new URL(redirectUri);
  } catch {
    throw new HttpError(
      503,
      "GOOGLE_REDIRECT_URI must be a valid absolute URL.",
    );
  }

  if (
    process.env.NODE_ENV === "production" &&
    redirectUrl.protocol !== "https:"
  ) {
    throw new HttpError(
      503,
      "Google Drive production redirect URI must use HTTPS.",
    );
  }

  return {
    clientId,
    clientSecret,
    redirectUri,
    authSecret,
  };
}

export function getGoogleDriveScopes(): string[] {
  return [
    "openid",
    "email",
    "profile",
    GOOGLE_DRIVE_SCOPE,
  ];
}

export function createGoogleOAuthState(
  userId: string,
  tenantId: string,
): {
  state: string;
  cookieValue: string;
} {
  const { authSecret } = getGoogleDriveOAuthConfig();

  if (!userId || !tenantId) {
    throw new HttpError(
      400,
      "Valid user and tenant information is required.",
    );
  }

  const state = randomBytes(32).toString("base64url");

  const payload: GoogleOAuthStatePayload = {
    state,
    userId,
    tenantId,
    createdAt: Date.now(),
  };

  const encodedPayload = Buffer.from(
    JSON.stringify(payload),
  ).toString("base64url");

  const signature = createHmac("sha256", authSecret)
    .update(encodedPayload)
    .digest("base64url");

  return {
    state,
    cookieValue: `${encodedPayload}.${signature}`,
  };
}

export function verifyGoogleOAuthState(
  cookieValue: string,
  returnedState: string,
  userId: string,
  tenantId: string,
): boolean {
  try {
    const { authSecret } = getGoogleDriveOAuthConfig();

    if (
      !cookieValue ||
      !returnedState ||
      !userId ||
      !tenantId
    ) {
      return false;
    }

    const parts = cookieValue.split(".");

    if (parts.length !== 2) {
      return false;
    }

    const [encodedPayload, suppliedSignature] = parts;

    if (!encodedPayload || !suppliedSignature) {
      return false;
    }

    const expectedSignature = createHmac(
      "sha256",
      authSecret,
    )
      .update(encodedPayload)
      .digest();

    const actualSignature = Buffer.from(
      suppliedSignature,
      "base64url",
    );

    if (
      actualSignature.length !== expectedSignature.length ||
      !timingSafeEqual(
        actualSignature,
        expectedSignature,
      )
    ) {
      return false;
    }

    const payload = JSON.parse(
      Buffer.from(
        encodedPayload,
        "base64url",
      ).toString("utf8"),
    ) as GoogleOAuthStatePayload;

    const age = Date.now() - payload.createdAt;

    const isValidAge =
      age >= 0 && age <= STATE_MAX_AGE_MS;

    return (
      isValidAge &&
      payload.state === returnedState &&
      payload.userId === userId &&
      payload.tenantId === tenantId
    );
  } catch {
    return false;
  }
}
