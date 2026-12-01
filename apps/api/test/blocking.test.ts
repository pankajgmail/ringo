import { beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

Object.assign(process.env, {
  PUBLIC_URL: "https://example.test", DATABASE_URL: "postgres://x", RETELL_API_KEY: "k",
  DEV_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"), KMS_KEY_ID: "", ADMIN_EMAILS: "boss@ringvo.me",
});

type Rec = Record<string, unknown>;
const tables = { users: [] as Rec[], outCalls: [] as Rec[] };
const col = (t: string) => new Proxy({ __t: t }, { get: (o, k) => (k === "__t" ? o.__t : k) });
vi.mock("drizzle-orm", () => ({
  eq: (c: string, v: unknown) => (r: Rec) => r[c] === v,
  isNull: (c: string) => (r: Rec) => r[c] == null,
  inArray: (c: string, vs: unknown[]) => (r: Rec) => vs.includes(r[c]),
  and: (...fs: ((r: Rec) => boolean)[]) => (r: Rec) => fs.every((f) => f(r)),
}));
vi.mock("../src/db/client.ts", () => {
  const rows = (t: { __t: keyof typeof tables }) => tables[t.__t];
  return {
    schema: { users: col("users"), outCalls: col("outCalls") },
    db: {
      select: () => ({ from: (t: never) => ({ where: async (f: (r: Rec) => boolean) => rows(t).filter(f).map((r) => ({ ...r })) }) }),
      update: (t: never) => ({ set: (v: Rec) => ({ where: (f: (r: Rec) => boolean) => {
        const hit = rows(t).filter(f); hit.forEach((r) => Object.assign(r, v));
        return Object.assign(Promise.resolve(hit), { returning: async () => hit.map((r) => ({ id: r.id })) });
      } }) }),
    },
  };
});
const stop = vi.fn(async () => undefined);
const finish = vi.fn(async () => undefined);
const cancel = vi.fn(async () => undefined);
vi.mock("../src/services/retell.ts", () => ({ retellConfigured: true, retell: { call: { stop } } }));
vi.mock("../src/jobs/dialer.ts", () => ({ finish }));
vi.mock("../src/jobs/queue.ts", () => ({ boss: { cancel }, QUEUE: { placeCall: "place-call" } }));
vi.mock("../src/lib/audit.ts", () => ({ audit: vi.fn(async () => undefined) }));

const { enforceModeration, BLOCKED_MESSAGE } = await import("../src/lib/blocking.ts");

const app = Fastify();
app.addHook("preHandler", async (req, reply) => {
  const id = req.headers["x-user"] as string;
  (req as unknown as { user: Rec }).user = { ...tables.users.find((u) => u.id === id)! };
  return enforceModeration(req, reply);
});
const ok = async () => ({ ok: true });
app.get("/v1/me", ok); app.delete("/v1/me", ok); app.get("/v1/places", ok);
app.post("/v1/out-calls", ok); app.post("/v1/admin/users/:id/block", ok);
await app.ready();

const send = (user: string, method: "GET" | "POST" | "DELETE", url: string, payload?: Rec) =>
  app.inject({ method, url, payload, headers: { "x-user": user } });

beforeEach(() => {
  tables.users.splice(0, Infinity,
    { id: "u1", email: "a@x.com", blockedAt: null },
    { id: "boss", email: "boss@ringvo.me", blockedAt: null });
  tables.outCalls.splice(0, Infinity,
    { id: "c1", userId: "u1", status: "in_progress", retellCallId: "r1", jobId: null },
    { id: "c2", userId: "u1", status: "scheduled", retellCallId: null, jobId: "j2" },
    { id: "c3", userId: "u1", status: "completed", retellCallId: "r3", jobId: null });
  vi.clearAllMocks();
});

describe("moderation gate", () => {
  it("lets clean requests through", async () => {
    const r = await send("u1", "POST", "/v1/out-calls", { goal: "Cancel my gym membership", providerId: "x" });
    expect(r.statusCode).toBe(200);
    expect(tables.users[0]!.blockedAt).toBeNull();
  });

  it("blocks the account on a flagged request, before the call is created, and stops pending calls", async () => {
    const r = await send("u1", "POST", "/v1/out-calls", { goal: "Tell them I will kill them if they don't refund me" });
    expect(r.statusCode).toBe(403);
    expect(r.json()).toEqual({ error: BLOCKED_MESSAGE, code: "account_blocked" });
    const u = tables.users[0]!;
    expect(u.blockedAt).toBeInstanceOf(Date);
    expect(u.blockedBy).toBe("auto");
    expect(u.blockedExcerpt).toContain("kill them");
    expect(stop).toHaveBeenCalledWith("r1");
    expect(finish).toHaveBeenCalledTimes(2); // c1 and c2, not the completed c3
    expect(cancel).toHaveBeenCalledWith("place-call", ["j2"]);
  });

  it("screens GET query text too (business search)", async () => {
    const r = await send("u1", "GET", "/v1/places?q=" + encodeURIComponent("f*cking idiots plumbing"));
    expect(r.statusCode).toBe(403);
  });

  it("once blocked, allows reading and deleting the account but nothing else", async () => {
    tables.users[0]!.blockedAt = new Date();
    expect((await send("u1", "GET", "/v1/me")).statusCode).toBe(200);
    expect((await send("u1", "DELETE", "/v1/me")).statusCode).toBe(200);
    const r = await send("u1", "POST", "/v1/out-calls", { goal: "Book a table" });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe("account_blocked");
  });

  it("doesn't screen an admin's own dashboard actions", async () => {
    const r = await send("boss", "POST", "/v1/admin/users/u1/block", { blocked: true, note: "shit" });
    expect(r.statusCode).toBe(200);
  });
});
