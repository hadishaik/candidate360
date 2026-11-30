import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { loadEnvConfig } from "@next/env";

// Load .env.local and other Next.js environment files
// BEFORE importing database modules.
loadEnvConfig(process.cwd());

function validatePassword(password: string, key: string): void {
  if (
    password.length < 12 ||
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/\d/.test(password)
  ) {
    throw new Error(
      `${key} must be at least 12 characters and include uppercase, lowercase and a number.`,
    );
  }
}

function getOptionalEmail(key: string): string | undefined {
  const email = process.env[key]?.trim().toLowerCase();

  if (!email) return undefined;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(`${key} must contain a valid email address.`);
  }

  return email;
}

function validateCredentialPair(
  email: string | undefined,
  password: string | undefined,
  emailKey: string,
  passwordKey: string,
): void {
  if (Boolean(email) !== Boolean(password)) {
    throw new Error(
      `Configure both ${emailKey} and ${passwordKey}, or leave both empty.`,
    );
  }
}

async function main(): Promise<void> {
  // Read and validate credentials before connecting to MongoDB.
  const tenantEmail = getOptionalEmail("SEED_ADMIN_EMAIL");
  const tenantPassword = process.env.SEED_ADMIN_PASSWORD || undefined;

  const superEmail = getOptionalEmail("SEED_SUPER_ADMIN_EMAIL");
  const superPassword = process.env.SEED_SUPER_ADMIN_PASSWORD || undefined;

  validateCredentialPair(
    tenantEmail,
    tenantPassword,
    "SEED_ADMIN_EMAIL",
    "SEED_ADMIN_PASSWORD",
  );

  validateCredentialPair(
    superEmail,
    superPassword,
    "SEED_SUPER_ADMIN_EMAIL",
    "SEED_SUPER_ADMIN_PASSWORD",
  );

  if (!tenantEmail && !superEmail) {
    console.log(
      "No seed credentials configured. Use /setup for the first tenant administrator or configure SEED_SUPER_ADMIN_* for a global Super Admin.",
    );
    return;
  }

  if (tenantPassword) {
    validatePassword(tenantPassword, "SEED_ADMIN_PASSWORD");
  }

  if (superPassword) {
    validatePassword(superPassword, "SEED_SUPER_ADMIN_PASSWORD");
  }

  // Import database modules only after loading environment variables.
  const { ensureDefaultTenant, ensureIndexes, getDb } =
    await import("../src/lib/db/mongodb");

  console.log("Connecting to MongoDB...");

  await ensureIndexes();

  const db = await getDb();
  const users = db.collection("users");
  const auditLogs = db.collection("auditLogs");
  const now = new Date();

  console.log("MongoDB connected successfully.");

  // --------------------------------------------------
  // 1. CREATE DEFAULT TENANT ADMINISTRATOR
  // --------------------------------------------------

  if (tenantEmail && tenantPassword) {
    console.log("Checking tenant administrator...");

    const tenant = await ensureDefaultTenant();

    const existingTenantUser = await users.findOne({
      tenantId: tenant._id,
      email: tenantEmail,
    });

    if (existingTenantUser) {
      if (existingTenantUser.role !== "TENANT_ADMIN") {
        throw new Error(
          `Email ${tenantEmail} already belongs to another user in the default tenant.`,
        );
      }

      console.log(`Tenant administrator already exists: ${tenantEmail}`);
    } else {
      const passwordHash = await bcrypt.hash(tenantPassword, 12);

      const result = await users.insertOne({
        tenantId: tenant._id,
        name: process.env.SEED_ADMIN_NAME?.trim() || "YI Tenant Administrator",
        email: tenantEmail,
        passwordHash,
        role: "TENANT_ADMIN",
        status: "ACTIVE",
        mustChangePassword: false,
        sessionVersion: 0,
        createdAt: now,
        updatedAt: now,
      });

      await auditLogs.insertOne({
        tenantId: tenant._id,
        actorId: result.insertedId,
        entityType: "user",
        entityId: result.insertedId,
        action: "SEED_TENANT_ADMIN",
        summary: "Created tenant administrator through seed script.",
        createdAt: now,
      });

      console.log(`Created tenant administrator account: ${tenantEmail}`);
    }
  }

  // --------------------------------------------------
  // 2. CREATE GLOBAL SUPER ADMINISTRATOR
  // --------------------------------------------------

  if (superEmail && superPassword) {
    console.log("Checking global Super Admin...");

    // Check the email across ALL tenants.
    // SUPER_ADMIN must not share an email with another account.
    const existingSuperUser = await users.findOne({
      email: superEmail,
    });

    if (existingSuperUser) {
      if (existingSuperUser.role !== "SUPER_ADMIN") {
        throw new Error(
          `Email ${superEmail} already belongs to a non-SUPER_ADMIN account. Use a different email.`,
        );
      }

      console.log(`Global Super Admin already exists: ${superEmail}`);
    } else {
      const passwordHash = await bcrypt.hash(superPassword, 12);

      // Global SUPER_ADMIN intentionally has no tenantId.
      const result = await users.insertOne({
        name:
          process.env.SEED_SUPER_ADMIN_NAME?.trim() ||
          "YI Platform Super Admin",
        email: superEmail,
        passwordHash,
        role: "SUPER_ADMIN",
        status: "ACTIVE",
        mustChangePassword: false,
        sessionVersion: 0,
        createdAt: now,
        updatedAt: now,
      });

      // Global audit event: intentionally not tenant-scoped.
      await auditLogs.insertOne({
        actorId: result.insertedId,
        entityType: "user",
        entityId: result.insertedId,
        action: "SEED_SUPER_ADMIN",
        summary: "Created global Super Admin through seed script.",
        createdAt: now,
      });

      console.log(`Created global Super Admin account: ${superEmail}`);
    }
  }

  console.log("------------------------------------");
  console.log("Yi-Candidate360 seeding completed.");
  console.log("------------------------------------");
}

main()
  .catch((error: unknown) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    // Close the Mongoose connection after seeding.
    await mongoose.disconnect().catch(() => undefined);
  });
