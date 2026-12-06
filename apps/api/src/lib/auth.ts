import type { FastifyReply, FastifyRequest } from "fastify";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { eq } from "drizzle-orm";
import { db, schema } from "../db/client.ts";
import { env } from "../env.ts";

export type User = typeof schema.users.$inferSelect;

/** Admins are listed by email in ADMIN_EMAILS. The email comes from the verified Google/Apple sign-in. */
export const isAdmin = (u: Pick<User, "email">) => env.ADMIN_EMAILS.includes(u.email.toLowerCase());

declare module "fastify" {
  interface FastifyRequest {
    user: User;
  }
}

const verifier = env.COGNITO_USER_POOL_ID
  ? CognitoJwtVerifier.create({ userPoolId: env.COGNITO_USER_POOL_ID, clientId: env.COGNITO_CLIENT_ID, tokenUse: "id" })
  : null;

type Identity = { providerName?: string };

/** Cognito's names for the identity providers HoldMeNot allows. No passwords: native Cognito users are refused. */
const TRUSTED_IDPS = new Set(["Google", "SignInWithApple"]);

/** HoldMeNot only accepts users who signed in with Google or Apple (federated through Cognito) and have an email. */
export function isTrustedSignIn(claims: Record<string, unknown>): boolean {
  const identities = Array.isArray(claims.identities) ? (claims.identities as Identity[]) : [];
  const idp = identities.find((i) => TRUSTED_IDPS.has(i.providerName ?? ""));
  if (!idp || typeof claims.email !== "string") return false;
  // Apple only returns verified addresses (or a private relay), and Cognito doesn't always map the flag.
  const verified = claims.email_verified === true || claims.email_verified === "true";
  return verified || idp.providerName === "SignInWithApple";
}

/** Verifies the Cognito ID token and loads (or creates on first login) the user row. */
export async function userFromToken(token: string | undefined, devUser?: string): Promise<User | null> {
  let sub: string, email: string, name = "";
  if (env.AUTH_DEV_BYPASS && devUser) {
    sub = `dev:${devUser}`;
    email = devUser;
  } else {
    if (!verifier || !token) return null;
    try {
      const claims = await verifier.verify(token);
      if (!isTrustedSignIn(claims)) return null;
      sub = claims.sub;
      email = String(claims.email);
      name = typeof claims.name === "string" ? claims.name : "";
    } catch {
      return null;
    }
  }
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.authSub, sub));
  if (existing) return existing.deletedAt ? null : existing;
  const [created] = await db.insert(schema.users).values({ authSub: sub, email, name }).onConflictDoNothing().returning();
  return created ?? (await db.select().from(schema.users).where(eq(schema.users.authSub, sub)))[0] ?? null;
}

export async function requireUser(req: FastifyRequest, reply: FastifyReply) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  const user = await userFromToken(token, req.headers["x-dev-user"] as string | undefined);
  if (!user) return reply.code(401).send({ error: "unauthorized" });
  req.user = user;
}
