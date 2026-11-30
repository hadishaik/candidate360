import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { HttpError } from "@/lib/security/http";

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createShareToken(): string {
  return randomBytes(32).toString("base64url");
}

function encryptionKey(): Buffer {
  const value = process.env.FIELD_ENCRYPTION_KEY;
  if (!value)
    throw new HttpError(
      503,
      "PF identifier storage is not configured. Add FIELD_ENCRYPTION_KEY before saving UAN or PF Member ID values.",
    );
  const key = Buffer.from(value, "base64");
  if (key.length !== 32)
    throw new HttpError(
      503,
      "FIELD_ENCRYPTION_KEY is invalid. Configure a base64-encoded 32-byte key before saving PF identifiers.",
    );
  return key;
}

export function encryptSensitive(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return `${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSensitive(value: string): string {
  const [iv, tag, data] = value.split(".");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(iv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

// --------------------------------------------------
// GOOGLE DRIVE OAUTH TOKEN ENCRYPTION
// AES-256-GCM
// --------------------------------------------------

function googleTokenEncryptionKey(): Buffer {
  const value = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;

  if (!value) {
    throw new HttpError(
      503,
      "Google Drive token encryption is not configured. Add GOOGLE_TOKEN_ENCRYPTION_KEY.",
    );
  }

  const key = Buffer.from(value, "base64");

  if (
    key.length !== 32 ||
    key.toString("base64") !== value.trim()
  ) {
    throw new HttpError(
      503,
      "GOOGLE_TOKEN_ENCRYPTION_KEY must be a valid base64-encoded 32-byte key.",
    );
  }

  return key;
}

export function encryptGoogleDriveToken(value: string): string {
  if (!value?.trim()) {
    throw new HttpError(400, "Google Drive token cannot be empty.");
  }

  const iv = randomBytes(12);

  const cipher = createCipheriv(
    "aes-256-gcm",
    googleTokenEncryptionKey(),
    iv,
  );

  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  return [
    iv.toString("base64url"),
    authTag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function decryptGoogleDriveToken(value: string): string {
  if (!value) {
    throw new HttpError(400, "Encrypted Google Drive token is missing.");
  }

  const parts = value.split(".");

  if (parts.length !== 3) {
    throw new HttpError(
      500,
      "Stored Google Drive credentials have an invalid format.",
    );
  }

  const [iv, authTag, encrypted] = parts;

  try {
    const ivBuffer = Buffer.from(iv, "base64url");
    const tagBuffer = Buffer.from(authTag, "base64url");
    const encryptedBuffer = Buffer.from(encrypted, "base64url");

    if (ivBuffer.length !== 12 || tagBuffer.length !== 16) {
      throw new Error("Invalid encryption parameters.");
    }

    const decipher = createDecipheriv(
      "aes-256-gcm",
      googleTokenEncryptionKey(),
      ivBuffer,
    );

    decipher.setAuthTag(tagBuffer);

    const decrypted = Buffer.concat([
      decipher.update(encryptedBuffer),
      decipher.final(),
    ]);

    return decrypted.toString("utf8");
  } catch {
    throw new HttpError(
      500,
      "Unable to decrypt Google Drive credentials. Verify GOOGLE_TOKEN_ENCRYPTION_KEY.",
    );
  }
}
