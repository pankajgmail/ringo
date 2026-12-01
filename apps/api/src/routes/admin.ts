import type { FastifyInstance } from "fastify";
import { and, avg, count, desc, eq, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import { AdminBlockSchema } from "@ringo/shared";
import { db, schema } from "../db/client.ts";
import { env } from "../env.ts";
import { isAdmin } from "../lib/auth.ts";
import { audit } from "../lib/audit.ts";
import { blockUser, unblockUser } from "../lib/blocking.ts";

export { isAdmin };

const UPCOMING = ["scheduled", "queued"] as const;
const LIVE = ["dialing", "in_progress", "awaiting_user"] as const;

/** Owner dashboard: who signed up, outbound vs inbound share, and how outbound calls ended up. */
export async function adminRoutes(app: FastifyInstance) {
  app.get("/v1/admin/stats", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ error: "Admins only" });

    const outCount = db.select({ userId: schema.outCalls.userId, n: count().as("out_n") }).from(schema.outCalls).groupBy(schema.outCalls.userId).as("oc");
    const inCount = db.select({ userId: schema.inCalls.userId, n: count().as("in_n") }).from(schema.inCalls).groupBy(schema.inCalls.userId).as("ic");

    const weekAgo = new Date(Date.now() - 7 * 864e5);
    const [[totals], users, byStatus, [inbound], [fbTotals], fbStars, fbRecent] = await Promise.all([
      db.select({
        total: count(),
        last7d: sql<number>`count(*) filter (where ${schema.users.createdAt} > ${weekAgo})::int`,
        verified: sql<number>`count(*) filter (where ${schema.users.phoneVerifiedAt} is not null)::int`,
      }).from(schema.users),
      db.select({
        id: schema.users.id, name: schema.users.name, email: schema.users.email, joinedAt: schema.users.createdAt,
        phoneVerified: sql<boolean>`${schema.users.phoneVerifiedAt} is not null`,
        outCalls: sql<number>`coalesce(${outCount.n}, 0)::int`, inCalls: sql<number>`coalesce(${inCount.n}, 0)::int`,
      }).from(schema.users)
        .leftJoin(outCount, eq(outCount.userId, schema.users.id))
        .leftJoin(inCount, eq(inCount.userId, schema.users.id))
        .orderBy(desc(schema.users.createdAt)).limit(500),
      db.select({ status: schema.outCalls.status, n: count() }).from(schema.outCalls).groupBy(schema.outCalls.status),
      db.select({ n: count() }).from(schema.inCalls),
      db.select({ n: count(), avg: avg(schema.feedback.rating) }).from(schema.feedback),
      db.select({ rating: schema.feedback.rating, n: count() }).from(schema.feedback).groupBy(schema.feedback.rating),
      db.select({ id: schema.feedback.id, rating: schema.feedback.rating, comment: schema.feedback.comment, platform: schema.feedback.platform,
        at: schema.feedback.createdAt, name: schema.users.name, email: schema.users.email })
        .from(schema.feedback).innerJoin(schema.users, eq(schema.users.id, schema.feedback.userId))
        .orderBy(desc(schema.feedback.createdAt)).limit(50),
    ]);

    const st = Object.fromEntries(byStatus.map((r) => [r.status, Number(r.n)])) as Record<string, number>;
    const sum = (keys: readonly string[]) => keys.reduce((a, k) => a + (st[k] ?? 0), 0);
    const out = Object.values(st).reduce((a, b) => a + b, 0);
    const inn = Number(inbound?.n ?? 0);

    await audit(req.user.id, "admin.stats");
    return {
      signups: { total: Number(totals?.total ?? 0), last7d: totals?.last7d ?? 0, verified: totals?.verified ?? 0 },
      users: users.map((u) => ({ ...u, joinedAt: u.joinedAt.toISOString() })),
      direction: { out, in: inn },
      feedback: {
        total: Number(fbTotals?.n ?? 0),
        average: fbTotals?.avg != null ? Math.round(Number(fbTotals.avg) * 10) / 10 : null,
        stars: [1, 2, 3, 4, 5].map((r) => Number(fbStars.find((x) => x.rating === r)?.n ?? 0)),
        recent: fbRecent.map((f) => ({ ...f, at: f.at.toISOString() })),
      },
      outcomes: { completed: st.completed ?? 0, upcoming: sum(UPCOMING), live: sum(LIVE), failed: st.failed ?? 0, cancelled: st.cancelled ?? 0 },
    };
  });

  /** Everyone signed up, newest activity first, with block status. Search matches name or email. */
  app.get<{ Querystring: { q?: string; filter?: "active" | "blocked" | "all" } }>("/v1/admin/users", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ error: "Admins only" });
    const q = (req.query.q ?? "").trim().slice(0, 80);
    const filter = req.query.filter ?? "active";
    const outCount = db.select({ userId: schema.outCalls.userId, n: count().as("out_n") }).from(schema.outCalls).groupBy(schema.outCalls.userId).as("oc");
    const where = and(
      isNull(schema.users.deletedAt),
      filter === "blocked" ? isNotNull(schema.users.blockedAt) : filter === "active" ? isNull(schema.users.blockedAt) : undefined,
      q ? or(ilike(schema.users.name, `%${q.replace(/[%_\\]/g, "\\$&")}%`), ilike(schema.users.email, `%${q.replace(/[%_\\]/g, "\\$&")}%`)) : undefined,
    );
    const rows = await db.select({
      id: schema.users.id, name: schema.users.name, email: schema.users.email, joinedAt: schema.users.createdAt, lastSeenAt: schema.users.lastSeenAt,
      phoneVerified: sql<boolean>`${schema.users.phoneVerifiedAt} is not null`, outCalls: sql<number>`coalesce(${outCount.n}, 0)::int`,
      blockedAt: schema.users.blockedAt, blockedReason: schema.users.blockedReason, blockedBy: schema.users.blockedBy, blockedExcerpt: schema.users.blockedExcerpt,
    }).from(schema.users).leftJoin(outCount, eq(outCount.userId, schema.users.id)).where(where)
      .orderBy(sql`${schema.users.blockedAt} desc nulls last`, sql`coalesce(${schema.users.lastSeenAt}, ${schema.users.createdAt}) desc`).limit(500);
    const [counts] = await db.select({
      active: sql<number>`count(*) filter (where ${schema.users.blockedAt} is null)::int`,
      blocked: sql<number>`count(*) filter (where ${schema.users.blockedAt} is not null)::int`,
    }).from(schema.users).where(isNull(schema.users.deletedAt));
    return {
      counts: { active: counts?.active ?? 0, blocked: counts?.blocked ?? 0 },
      users: rows.map((u) => ({
        ...u, isAdmin: env.ADMIN_EMAILS.includes(u.email.toLowerCase()),
        joinedAt: u.joinedAt.toISOString(), lastSeenAt: u.lastSeenAt?.toISOString() ?? null, blockedAt: u.blockedAt?.toISOString() ?? null,
      })),
    };
  });

  /** Block or unblock a user. Blocking hangs up their live calls and cancels queued ones. Admins can't be blocked. */
  app.post<{ Params: { id: string } }>("/v1/admin/users/:id/block", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ error: "Admins only" });
    const { blocked } = AdminBlockSchema.parse(req.body);
    const [target] = await db.select().from(schema.users).where(and(eq(schema.users.id, req.params.id), isNull(schema.users.deletedAt)));
    if (!target) return reply.code(404).send({ error: "User not found" });
    if (blocked && isAdmin(target)) return reply.code(400).send({ error: "Admins can't be blocked. Remove them from the admin list first." });
    const by = req.user.email;
    if (blocked) await blockUser(target, "Blocked by an admin", by);
    else await unblockUser(target.id, by);
    await audit(req.user.id, blocked ? "admin.block" : "admin.unblock", { userId: target.id });
    return { ok: true, blocked };
  });
}
