import Fastify from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import { ZodError } from "zod";
import { env } from "./env.ts";
import { requireUser, userFromToken } from "./lib/auth.ts";
import { enforceModeration, touchLastSeen } from "./lib/blocking.ts";
import { pool } from "./db/client.ts";
import { meRoutes } from "./routes/me.ts";
import { callRoutes } from "./routes/calls.ts";
import { placesRoutes } from "./routes/places.ts";
import { adminRoutes } from "./routes/admin.ts";
import { retellRoutes } from "./routes/retell.ts";
import { calendarCallback, calendarRoutes } from "./routes/calendar.ts";
import { billingRoutes } from "./routes/billing.ts";
import { feedbackRoutes } from "./routes/feedback.ts";
import { webhookRoutes } from "./routes/webhooks.ts";
import { attach } from "./services/live.ts";

export async function buildApp() {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === "production" ? "info" : "debug",
      redact: ["req.headers.authorization", "req.headers[\"x-retell-signature\"]"],
      // /v1/live carries the sign-in token in the query string (browsers can't set WebSocket headers). Never log it.
      serializers: { req: (r) => ({ method: r.method, url: r.url.replace(/([?&](token|dev)=)[^&]*/g, "$1[redacted]"), remoteAddress: r.ip }) },
    },
    trustProxy: true,
    // ask_user long-polls up to ~90s
    requestTimeout: 120_000,
  });

  // Keep the raw body: Retell signatures are computed over the exact bytes.
  app.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
    (req as unknown as { rawBody: string }).rawBody = body as string;
    try {
      done(null, body ? JSON.parse(body as string) : {});
    } catch (e) {
      done(e as Error, undefined);
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "invalid_request", issues: err.issues });
    req.log.error(err);
    const e = err as { statusCode?: number; message?: string };
    const status = e.statusCode ?? 500;
    if (status === 402) return reply.code(402).send({ error: e.message, code: "payment_required" });
    return reply.code(status).send({ error: status >= 500 ? "internal_error" : e.message });
  });

  // The web app is served from the same origin and the iOS/Android apps send no Origin header,
  // so only the app's own origin (and the local dev server) may call the API from a browser.
  const origins = [new URL(env.PUBLIC_URL).origin, ...env.EXTRA_WEB_ORIGINS, ...(env.NODE_ENV === "production" ? [] : ["http://localhost:8081"])];
  await app.register(cors, { origin: origins, methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] });
  app.addHook("onSend", async (_req, reply) => {
    reply.header("cache-control", "no-store");
    reply.header("x-content-type-options", "nosniff");
  });
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });
  await app.register(websocket);

  app.get("/health", async () => {
    await pool.query("select 1");
    return { ok: true };
  });

  // Webhooks and agent tools: Retell signature auth, no user session.
  await app.register(retellRoutes);
  // Google sends the browser back here after calendar consent; the user is identified by the encrypted state.
  await app.register(calendarCallback);
  // Twilio message replies and Stripe events: signature-checked, no user session.
  await app.register(webhookRoutes);

  // App API: Cognito-authenticated.
  await app.register(async (api) => {
    api.addHook("preHandler", requireUser);
    // Blocked users can only read and delete; everyone else's free text is screened before any route acts on it.
    api.addHook("preHandler", async (req, reply) => {
      if (reply.sent) return;
      void touchLastSeen(req.user);
      return enforceModeration(req, reply);
    });
    await api.register(meRoutes);
    await api.register(callRoutes);
    await api.register(placesRoutes);
    await api.register(adminRoutes);
    await api.register(calendarRoutes);
    await api.register(billingRoutes);
    await api.register(feedbackRoutes);
  });

  // Live updates. Browsers can't set headers on WebSocket, so the token comes as a query param.
  app.get<{ Querystring: { token?: string; dev?: string } }>("/v1/live", { websocket: true }, async (socket, req) => {
    const user = await userFromToken(req.query.token, req.query.dev);
    if (!user) return socket.close(4401, "unauthorized");
    if (user.blockedAt) return socket.close(4403, "account blocked");
    attach(user.id, socket);
    socket.send(JSON.stringify({ type: "hello" }));
  });

  return app;
}
