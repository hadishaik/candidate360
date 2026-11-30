import "next-auth";

declare module "next-auth" {
  interface User {
    tenantId: string;
    role: "SUPER_ADMIN" | "TENANT_ADMIN" | "ADMIN" | "RECRUITER" | "TRAINER" | "INTERVIEWER" | "CANDIDATE";
    sessionVersion: number;
    mustChangePassword: boolean;
  }
  interface Session {
    user: {
      id: string;
      tenantId: string;
      role: "SUPER_ADMIN" | "TENANT_ADMIN" | "ADMIN" | "RECRUITER" | "TRAINER" | "INTERVIEWER" | "CANDIDATE";
      sessionVersion: number;
      mustChangePassword: boolean;
      name?: string | null;
      email?: string | null;
      image?: string | null;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT { role?: string; tenantId?: string; sessionVersion?: number; mustChangePassword?: boolean }
}
