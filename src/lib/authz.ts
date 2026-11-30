import { ObjectId } from "mongodb";
import { auth } from "@/lib/auth";
import { getDb } from "@/lib/db/mongodb";
import { HttpError } from "@/lib/security/http";

/**
 * TENANT_ADMIN is the persisted bootstrap role. It is normalized to ADMIN
 * for the request context so existing UI and authorization checks remain
 * compatible. Do not use client-provided role values for authorization.
 */
export type Role =
  | "SUPER_ADMIN"
  | "TENANT_ADMIN"
  | "ADMIN"
  | "RECRUITER"
  | "TRAINER"
  | "INTERVIEWER"
  | "CANDIDATE";

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  tenantId: string;
  mustChangePassword: boolean;
};

export type Permission =
  | "tenant:manage"
  | "users:manage"
  | "candidates:read"
  | "candidates:write"
  | "candidates:export"
  | "training:manage"
  | "recruitment:read"
  | "recruitment:write"
  | "recruitment:manage"
  | "interviews:manage"
  | "reports:read"
  | "billing:manage"
  | "audit:read"
  | "settings:manage";

const adminPermissions: Permission[] = [
  "tenant:manage",
  "users:manage",
  "candidates:read",
  "candidates:write",
  "candidates:export",
  "training:manage",
  "recruitment:read",
  "recruitment:write",
  "recruitment:manage",
  "interviews:manage",
  "reports:read",
  "billing:manage",
  "audit:read",
  "settings:manage",
];

const rolePermissions: Record<Role, Permission[]> = {
  SUPER_ADMIN: adminPermissions,
  TENANT_ADMIN: adminPermissions,
  ADMIN: adminPermissions,
  RECRUITER: [
    "candidates:read",
    "candidates:write",
    "candidates:export",
    "recruitment:read",
    "recruitment:write",
    "recruitment:manage",
    "interviews:manage",
    "reports:read",
  ],
  TRAINER: [
    "candidates:read",
    "training:manage",
    "recruitment:read",
    "recruitment:write",
  ],
  INTERVIEWER: ["candidates:read", "recruitment:read", "interviews:manage"],
  CANDIDATE: ["candidates:read"],
};

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id || !ObjectId.isValid(id)) return null;

  const db = await getDb();
  const user = await db.collection("users").findOne(
    {
      _id: new ObjectId(id),
      status: "ACTIVE",
      sessionVersion: session.user.sessionVersion ?? 0,
    },
    {
      projection: {
        name: 1,
        email: 1,
        role: 1,
        tenantId: 1,
        mustChangePassword: 1,
      },
    },
  );

  if (!user) return null;
  if (user.role !== "SUPER_ADMIN" && !ObjectId.isValid(String(user.tenantId || "")))
    return null;

  if (user.tenantId) {
    const tenant = await db.collection("tenants").findOne(
      { _id: user.tenantId },
      { projection: { status: 1 } },
    );
    if (!tenant || tenant.status === "SUSPENDED") return null;
  }

  const role = (
    user.role === "TENANT_ADMIN" || user.role === "ADMIN" ? "ADMIN" : user.role
  ) as Role;
  if (!rolePermissions[role]) return null;

  return {
    id,
    name: String(user.name || ""),
    email: String(user.email || ""),
    role,
    tenantId: user.tenantId ? String(user.tenantId) : "",
    mustChangePassword: Boolean(user.mustChangePassword),
  };
}

export async function requireUser(roles?: Role[]): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Authentication required.");
  if (roles && !roles.includes(user.role))
    throw new HttpError(403, "You do not have permission to perform this action.");
  return user;
}

export function hasPermission(
  user: Pick<CurrentUser, "role">,
  permission: Permission,
): boolean {
  return rolePermissions[user.role]?.includes(permission) ?? false;
}

export function requirePermission(
  user: Pick<CurrentUser, "role">,
  permission: Permission,
): void {
  if (!hasPermission(user, permission))
    throw new HttpError(403, `Missing permission: ${permission}.`);
}

export function tenantScope(user: CurrentUser) {
  if (user.role === "SUPER_ADMIN")
    throw new HttpError(
      403,
      "Global Super Admin accounts must use platform administration endpoints.",
    );
  if (!ObjectId.isValid(user.tenantId))
    throw new HttpError(403, "A valid tenant context is required.");
  return { tenantId: new ObjectId(user.tenantId) };
}
