import type { FastifyReply, FastifyRequest } from "fastify";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "../db/client.ts";
import { retell, retellConfigured } from "../services/retell.ts";
import { boss, QUEUE } from "../jobs/queue.ts";
import { finish } from "../jobs/dialer.ts";
import { isAdmin, type User } from "./auth.ts";
import { audit } from "./audit.ts";
import { checkPayload, describe } from "./moderation.ts";

export const BLOCKED_MESSAGE = "Your HoldMeNot account is blocked because a request broke our rules on abusive, threatening or offensive language. If you think this is a mistake, email holdmenot.support@gmail.com.";

/** What a blocked user may still do: read their own data, sign out, and delete their account (App Store 5.1.1(v)). */
const ALLOWED_WHEN_BLOCKED = (method: string, path: string) =>
  method === "GET" || method === "HEAD" || (method === "DELETE" && path === "/v1/me");

const PENDING = ["scheduled", "queued", "dialing", "in_progress", "awaiting_user"] as const;

/**
 * Blocks a user and stops everything HoldMeNot is doing for them: live calls are hung up and queued or scheduled
 * calls are cancelled. Blocking someone who is already blocked does nothing and returns false.
 */
export async function blockUser(user: Pick<User, "id">, reason: string, by: string, excerpt?: string) {
  const [row] = await db.update(schema.users)
    .set({ blockedAt: new Date(), blockedReason: reason, blockedBy: by, blockedExcerpt: excerpt?.slice(0, 200) ?? null })
    .where(and(eq(schema.users.id, user.id), isNull(schema.users.blockedAt))).returning({ id: schema.users.id });
  if (!row) return false;
  const calls = await db.select({ id: schema.outCalls.id, jobId: schema.outCalls.jobId, retellCallId: schema.outCalls.retellCallId })
    .from(schema.outCalls).where(and(eq(schema.outCalls.userId, user.id), inArray(schema.outCalls.status, [...PENDING])));
  for (const c of calls) {
    if (c.retellCallId && retellConfigured) await retell.call.stop(c.retellCallId).catch(() => undefined);
    await finish(c.id, user.id, { status: "cancelled", outcome: "cancelled", summary: "Cancelled: your account is blocked." });
  }
  const jobs = calls.map((c) => c.jobId).filter((x): x is string => !!x);
  if (jobs.length) await boss.cancel(QUEUE.placeCall, jobs).catch(() => undefined);
  await audit(user.id, "user.blocked", { reason, by, cancelledCalls: calls.length });
  return true;
}

export async function unblockUser(userId: string, by: string) {
  const [row] = await db.update(schema.users).set({ blockedAt: null, blockedReason: null, blockedBy: null, blockedExcerpt: null })
    .where(eq(schema.users.id, userId)).returning({ id: schema.users.id });
  if (row) await audit(userId, "user.unblocked", { by });
  return !!row;
}

const blockedReply = (reply: FastifyReply) => reply.code(403).send({ error: BLOCKED_MESSAGE, code: "account_blocked" });

/**
 * Runs after sign-in on every app request. A blocked user can only read and delete. Every other request's
 * free text (body and query) goes through the moderation filter first; a hit blocks the account on the spot,
 * so the call is never queued. Business search (GET /v1/places) is screened the same way.
 */
export async function enforceModeration(req: FastifyRequest, reply: FastifyReply) {
  const path = req.url.split("?")[0]!;
  if (req.user.blockedAt) {
    if (ALLOWED_WHEN_BLOCKED(req.method, path)) return;
    return blockedReply(reply);
  }
  // Admin search and block actions aren't user requests to HoldMeNot.
  if (path.startsWith("/v1/admin/") && isAdmin(req.user)) return;
  const hit = checkPayload(req.method === "GET" ? req.query : req.body);
  if (!hit) return;
  const reason = describe(hit);
  await blockUser(req.user, reason, "auto", hit.excerpt);
  req.log.warn({ userId: req.user.id, kind: hit.kind, field: hit.field }, "[moderation] user blocked");
  return blockedReply(reply);
}

/** Last time we saw the user, written at most every 5 minutes so it doesn't add a write to every request. */
export async function touchLastSeen(user: User) {
  if (user.lastSeenAt && Date.now() - user.lastSeenAt.getTime() < 5 * 60_000) return;
  await db.update(schema.users).set({ lastSeenAt: new Date() }).where(eq(schema.users.id, user.id)).catch(() => undefined);
}
