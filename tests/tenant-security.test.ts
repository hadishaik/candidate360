import test from "node:test";
import assert from "node:assert/strict";
import { candidateSchema, resourceSchemas } from "../src/lib/validations/schemas";
import { hasPermission, tenantScope } from "../src/lib/authz";

test("candidate schema uses secondary contact fields and strips legacy proxy fields", () => {
  const parsed = candidateSchema.parse({ fullName: "Test Candidate", primaryEmail: "test@example.com", primaryPhone: "9876543210", highestQualification: "Graduate", keySkills: ["React"], targetRoles: ["Developer"], secondaryPhone: "9123456780", secondaryEmail: "backup@example.com", emergencyContactName: "Parent", emergencyContactRelationship: "Parent", proxyPhone: "0000000000", proxyEmail: "old@example.com" });
  assert.equal(parsed.secondaryPhone, "9123456780");
  assert.equal(parsed.secondaryEmail, "backup@example.com");
  assert.equal("proxyPhone" in parsed, false);
  assert.equal("proxyEmail" in parsed, false);
});

test("interview scorecards reject scores above their maximum", () => {
  const result = resourceSchemas.interviews.safeParse({ applicationId: "507f1f77bcf86cd799439011", roundName: "L1 Technical", scheduledAt: "2026-11-16T10:00", status: "CLEARED", scorecard: [{ competency: "Problem solving", score: 6, maxScore: 5 }] });
  assert.equal(result.success, false);
});

test("role permissions distinguish tenant administration and recruiters", () => {
  assert.equal(hasPermission({ role: "TENANT_ADMIN" }, "settings:manage"), true);
  assert.equal(hasPermission({ role: "ADMIN" }, "settings:manage"), true);
  assert.equal(hasPermission({ role: "RECRUITER" }, "interviews:manage"), true);
  assert.equal(hasPermission({ role: "TRAINER" }, "billing:manage"), false);
});

test("tenant scope always scopes tenant users and leaves global super admin unscoped", () => {
  const tenantUser = { id: "507f1f77bcf86cd799439011", name: "Admin", email: "admin@example.com", role: "ADMIN" as const, tenantId: "507f1f77bcf86cd799439012", mustChangePassword: false };
  const scope = tenantScope(tenantUser) as { tenantId: unknown };
  assert.equal(String(scope.tenantId), tenantUser.tenantId);
  const superAdmin = { ...tenantUser, role: "SUPER_ADMIN" as const, tenantId: "" };
  assert.throws(() => tenantScope(superAdmin));
});
