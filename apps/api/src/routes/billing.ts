import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "../db/client.ts";
import { env } from "../env.ts";
import { billingSummary, checkoutUrl, isSubscribed, portalUrl, stripe, storeConfigured, syncStore } from "../services/billing.ts";

// Where Stripe may send the browser back to: the web app itself, or the native app's scheme.
const ReturnTo = z.string().refine((r) => r.startsWith("ringo://") || r.startsWith(new URL(env.PUBLIC_URL).origin + "/"), "bad return URL");

/** Signed-in billing routes: plan status, start a subscription, manage it. */
export async function billingRoutes(app: FastifyInstance) {
  app.get("/v1/billing", async (req) => billingSummary(req.user));

  app.post("/v1/billing/checkout", { config: { rateLimit: { max: 10, timeWindow: "1 hour" } } }, async (req, reply) => {
    if (!stripe) return reply.code(503).send({ error: "Payments aren't switched on yet." });
    if (isSubscribed(req.user)) return reply.code(409).send({ error: "You're already subscribed." });
    const { returnTo } = z.object({ returnTo: ReturnTo }).parse(req.body);
    return { url: await checkoutUrl(req.user, returnTo) };
  });

  app.post("/v1/billing/portal", { config: { rateLimit: { max: 10, timeWindow: "1 hour" } } }, async (req, reply) => {
    if (!stripe) return reply.code(503).send({ error: "Payments aren't switched on yet." });
    if (!req.user.stripeCustomerId) return reply.code(404).send({ error: "No subscription yet." });
    const { returnTo } = z.object({ returnTo: ReturnTo }).parse(req.body);
    return { url: await portalUrl(req.user, returnTo) };
  });

  /** The app calls this right after a purchase or restore, so calls unlock without waiting for the webhook. */
  app.post("/v1/billing/store/sync", { config: { rateLimit: { max: 30, timeWindow: "1 hour" } } }, async (req, reply) => {
    if (!storeConfigured()) return reply.code(503).send({ error: "In-app purchases aren't switched on yet." });
    await syncStore(req.user.id);
    const fresh = await db.query.users.findFirst({ where: eq(schema.users.id, req.user.id) });
    return billingSummary(fresh ?? req.user);
  });
}
