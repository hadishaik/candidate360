import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";

import { ensureIndexes, getDb } from "@/lib/db/mongodb";
import { requireUser } from "@/lib/authz";
import { GoogleDriveIntegration } from "@/lib/db/models";
import { decryptGoogleDriveToken } from "@/lib/security/crypto";
import {
  assertSameOrigin,
  HttpError,
  jsonError,
  readJson,
} from "@/lib/security/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

type RequestBody = {
  sessionId?: string;
  fileId?: string;
  fileName?: string;
  mimeType?: string;
  webViewLink?: string;
};

type GoogleTokenResponse = {
  access_token?: string;
  error?: string;
};

type GooglePermission = {
  id?: string;
  emailAddress?: string;
  role?: string;
};

type GoogleDriveIntegrationLean = {
  refreshTokenEncrypted?: string | null;
  scopes?: string[];
};

async function getGoogleAccessToken(tenantId: ObjectId) {
  const integrationResult = await GoogleDriveIntegration.findOne({
    tenantId,
    provider: "GOOGLE_DRIVE",
    status: "CONNECTED",
  })
    .select("+refreshTokenEncrypted")
    .lean()
    .exec();

  // findOne() returns one document or null.
  // Explicitly type the lean document to avoid the model's
  // array-or-document TypeScript inference.
  const integration =
    integrationResult as unknown as GoogleDriveIntegrationLean | null;

  if (!integration?.refreshTokenEncrypted) {
    throw new HttpError(
      401,
      "Google Drive is not connected. Reconnect your account.",
    );
  }

  if (!(integration.scopes || []).includes(DRIVE_SCOPE)) {
    throw new HttpError(
      403,
      "Google Drive file permission is missing. Reconnect Google Drive.",
    );
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new HttpError(503, "Google OAuth is not configured.");
  }

  const refreshToken = decryptGoogleDriveToken(
    integration.refreshTokenEncrypted,
  );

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
  });

  const result = (await response.json()) as GoogleTokenResponse;

  if (!response.ok || !result.access_token) {
    throw new HttpError(
      401,
      "Unable to authenticate with Google Drive. Reconnect your account.",
    );
  }

  return result.access_token;
}

export async function GET(request: Request) {
  try {
    await ensureIndexes();

    const user = await requireUser(["ADMIN"]);
    const tenantId = new ObjectId(user.tenantId);

    const sessionId = new URL(request.url).searchParams.get("sessionId");

    if (!sessionId || !ObjectId.isValid(sessionId)) {
      throw new HttpError(400, "Invalid session ID.");
    }

    const db = await getDb();

    const records = await db
      .collection("trainingRecordingDistributions")
      .find({
        tenantId,
        sessionId: new ObjectId(sessionId),
      })
      .sort({ createdAt: -1 })
      .toArray();

    return NextResponse.json({
      items: records.map((record) => ({
        ...record,
        _id: String(record._id),
        candidateId: String(record.candidateId),
        candidateJourneyId: String(record.candidateJourneyId),
        sessionId: String(record.sessionId),
      })),
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await ensureIndexes();

    const user = await requireUser(["ADMIN"]);

    const tenantId = new ObjectId(user.tenantId);

    const body = (await readJson(request)) as RequestBody;

    const { sessionId, fileId, fileName, mimeType, webViewLink } = body;

    if (
      !sessionId ||
      !ObjectId.isValid(sessionId) ||
      !fileId ||
      fileId.length > 512 ||
      !fileName ||
      !mimeType?.startsWith("video/")
    ) {
      throw new HttpError(400, "Invalid session or recording details.");
    }

    const db = await getDb();

    // Verify the completed session belongs to this tenant.
    const session = await db.collection("trainingSessions").findOne({
      _id: new ObjectId(sessionId),
      tenantId,
      status: "COMPLETED",
    });

    if (!session || !session.batchId) {
      throw new HttpError(404, "Completed training session was not found.");
    }

    const batchId = session.batchId as ObjectId;

    // Resolve only active batch enrollments and their candidates.
    const recipients = await db
      .collection("batchEnrollments")
      .aggregate<{
        journeyId: ObjectId;
        candidateId: ObjectId;
        email: string;
      }>([
        {
          $match: {
            tenantId,
            batchId,
            status: "ACTIVE",
          },
        },
        {
          $lookup: {
            from: "candidateJourneys",
            let: { journeyId: "$candidateJourneyId" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$_id", "$$journeyId"] },
                  tenantId,
                  status: "ACTIVE",
                },
              },
            ],
            as: "journey",
          },
        },
        { $unwind: "$journey" },
        {
          $lookup: {
            from: "candidates",
            let: { candidateId: "$journey.candidateId" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$_id", "$$candidateId"] },
                  tenantId,
                },
              },
            ],
            as: "candidate",
          },
        },
        { $unwind: "$candidate" },
        {
          $project: {
            journeyId: "$journey._id",
            candidateId: "$candidate._id",
            email: "$candidate.primaryEmail",
          },
        },
      ])
      .toArray();

    if (!recipients.length) {
      throw new HttpError(
        400,
        "No active candidates were found in this batch.",
      );
    }

    const accessToken = await getGoogleAccessToken(tenantId);

    const collection = db.collection("trainingRecordingDistributions");

    let shared = 0;
    let failed = 0;
    let skipped = 0;

    for (const recipient of recipients) {
      const email = String(recipient.email || "")
        .trim()
        .toLowerCase();

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        failed++;

        await collection.updateOne(
          {
            tenantId,
            sessionId: new ObjectId(sessionId),
            candidateId: recipient.candidateId,
          },
          {
            $set: {
              batchId,
              fileId,
              fileName,
              mimeType,
              status: "FAILED",
              lastError: "Candidate email address is missing or invalid.",
              sharedBy: new ObjectId(user.id),
              candidateJourneyId: recipient.journeyId,
            },
            $setOnInsert: {
              candidateEmail: email || "unavailable",
              attempts: 0,
            },
            $inc: { attempts: 1 },
          },
          { upsert: true },
        );

        continue;
      }

      // Skip an already-shared recording for the same session.
      const existing = await collection.findOne({
        tenantId,
        sessionId: new ObjectId(sessionId),
        candidateId: recipient.candidateId,
        fileId,
        status: "SHARED",
      });

      if (existing) {
        skipped++;
        continue;
      }

      await collection.updateOne(
        {
          tenantId,
          sessionId: new ObjectId(sessionId),
          candidateId: recipient.candidateId,
        },
        {
          $set: {
            batchId,
            fileId,
            fileName,
            mimeType,
            webViewLink,
            candidateEmail: email,
            candidateJourneyId: recipient.journeyId,
            status: "PENDING",
            lastError: null,
            sharedBy: new ObjectId(user.id),
          },
          $setOnInsert: { attempts: 0 },
        },
        { upsert: true },
      );

      try {
        // Check whether the candidate already has access.
        const listResponse = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?fields=permissions(id,emailAddress,role)&supportsAllDrives=true`,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
            cache: "no-store",
          },
        );

        if (!listResponse.ok) {
          throw new Error("Unable to check existing Drive permissions.");
        }

        const permissionData = (await listResponse.json()) as {
          permissions?: GooglePermission[];
        };

        const existingPermission = (permissionData.permissions || []).find(
          (permission) => permission.emailAddress?.toLowerCase() === email,
        );

        let permissionId = existingPermission?.id;

        if (!existingPermission) {
          const permissionResponse = await fetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?sendNotificationEmail=true&supportsAllDrives=true`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                type: "user",
                role: "reader",
                emailAddress: email,
              }),
            },
          );

          const permissionResult = await permissionResponse.json();

          if (!permissionResponse.ok) {
            throw new Error(
              permissionResult.error?.message ||
                "Google Drive permission could not be created.",
            );
          }

          permissionId = permissionResult.id;
        }

        await collection.updateOne(
          {
            tenantId,
            sessionId: new ObjectId(sessionId),
            candidateId: recipient.candidateId,
          },
          {
            $set: {
              status: "SHARED",
              permissionId,
              sharedAt: new Date(),
              lastError: null,
              candidateEmail: email,
            },
            $inc: { attempts: 1 },
          },
        );

        shared++;
      } catch (error) {
        failed++;

        await collection.updateOne(
          {
            tenantId,
            sessionId: new ObjectId(sessionId),
            candidateId: recipient.candidateId,
          },
          {
            $set: {
              status: "FAILED",
              lastError:
                error instanceof Error
                  ? error.message
                  : "Google Drive sharing failed.",
            },
            $inc: { attempts: 1 },
          },
        );
      }
    }

    return NextResponse.json({
      success: failed === 0,
      total: recipients.length,
      shared,
      failed,
      skipped,
    });
  } catch (error) {
    return jsonError(error);
  }
}
