import { createHash } from "node:crypto";
import { getDb } from "@/lib/db/mongodb";

/**
 * Shared fixed-window limiter backed by MongoDB. It works across Node instances,
 * unlike an in-process Map. For very high request volume, replace this adapter
 * with Redis/Upstash to avoid making the primary database a limiter hot spot.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  if (!key || key.length > 512 || !Number.isSafeInteger(limit) || limit < 1 ||
      !Number.isSafeInteger(windowMs) || windowMs < 1_000) {
    throw new Error("Invalid rate-limit configuration.");
  }

  const now = Date.now();
  const bucket = Math.floor(now / windowMs);
  const expiresAt = new Date((bucket + 1) * windowMs + 60_000);
  // Do not persist raw email addresses or other caller-supplied identifiers.
  const keyHash = createHash("sha256").update(key).digest("hex");
  const collection = (await getDb()).collection("rateLimits");
  const filter = { key: keyHash, bucket };
  const update = {
    $inc: { count: 1 },
    $setOnInsert: { expiresAt, createdAt: new Date(now) },
  };

  try {
    const result = await collection.findOneAndUpdate(filter, update, {
      upsert: true,
      returnDocument: "after",
    });
    return Number(result?.count ?? 0) <= limit;
  } catch (error) {
    // Concurrent first requests can race on the unique (key,bucket) index.
    // Retry as an update after the winning request creates the bucket.
    if (!(error && typeof error === "object" && "code" in error &&
      (error as { code: number }).code === 11000)) {
      throw error;
    }
    const result = await collection.findOneAndUpdate(filter, {
      $inc: { count: 1 },
    }, { returnDocument: "after" });
    return Number(result?.count ?? 0) <= limit;
  }
}
