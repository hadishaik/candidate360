import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { getDb } from "@/lib/db/mongodb";
import { rateLimit } from "@/lib/security/rate-limit";

const credentialsSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt", maxAge: 60 * 60 * 8 },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      name: "Email and password",
      credentials: { email: { label: "Email", type: "email" }, password: { label: "Password", type: "password" } },
      async authorize(raw, request) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const email = parsed.data.email.toLowerCase().trim();
        const allowed = await rateLimit(`login:${email}`, 8, 15 * 60 * 1000);
        if (!allowed) return null;
        const database = await getDb();
        const rawHost = request.headers.get("host") || "";
        const host = rawHost.toLowerCase().split(":")[0];
        const tenant = await database.collection("tenants").findOne({ $or: [{ domain: host }, { subdomain: host.split(".")[0] }] });
        const defaultTenant = tenant || await database.collection("tenants").findOne({ slug: "yi-consultations" });
        const user = await database.collection("users").findOne({ email, status: "ACTIVE", $or: [{ role: "SUPER_ADMIN" }, ...(defaultTenant ? [{ tenantId: defaultTenant._id }] : [])] });
        if (!user?.passwordHash || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) return null;
        await database.collection("users").updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date(), updatedAt: new Date() } });
        return {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          tenantId: user.tenantId?.toString?.() || "",
          sessionVersion: Number(user.sessionVersion || 0),
          mustChangePassword: Boolean(user.mustChangePassword),
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.sub = user.id;
        token.role = (user as { role?: string }).role;
        token.tenantId = (user as { tenantId?: string }).tenantId;
        token.sessionVersion = (user as { sessionVersion?: number }).sessionVersion ?? 0;
        token.mustChangePassword = (user as { mustChangePassword?: boolean }).mustChangePassword ?? false;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) {
        session.user.id = token.sub;
        session.user.role = String(token.role || "TRAINER") as "SUPER_ADMIN" | "TENANT_ADMIN" | "ADMIN" | "RECRUITER" | "TRAINER" | "INTERVIEWER" | "CANDIDATE";
        session.user.tenantId = String(token.tenantId || "");
        session.user.sessionVersion = Number(token.sessionVersion || 0);
        session.user.mustChangePassword = Boolean(token.mustChangePassword);
      }
      return session;
    },
  },
});
