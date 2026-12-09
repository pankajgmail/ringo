import { beforeEach, describe, expect, it, vi } from "vitest";

Object.assign(process.env, {
  PUBLIC_URL: "https://example.test", DATABASE_URL: "postgres://x", DEV_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"), KMS_KEY_ID: "",
  STRIPE_SECRET_KEY: "sk_test_x", ADMIN_EMAILS: "boss@example.test",
});

let used = 0;
vi.mock("../src/db/client.ts", () => ({
  schema: { outCalls: {}, users: {} },
  db: { select: () => ({ from: () => ({ where: async () => [{ n: used }] }) }) },
}));
vi.mock("drizzle-orm", () => ({ and: vi.fn(), eq: vi.fn(), isNotNull: vi.fn(), ne: vi.fn(), or: vi.fn(), sql: Object.assign(vi.fn(), {}) }));
vi.mock("../src/lib/audit.ts", () => ({ audit: vi.fn() }));
vi.mock("stripe", () => ({ default: class { } }));

const { assertCanCall, billingSummary, isSubscribed, storeFields } = await import("../src/services/billing.ts");
const { parseReply } = await import("../src/services/messaging.ts");

const user = (over: Record<string, unknown> = {}) => ({ id: "u1", email: "me@example.test", subscriptionStatus: null, subscriptionPeriodEnd: null, subscriptionCancelAtPeriodEnd: false, ...over }) as never;

beforeEach(() => { used = 0; });

describe("free calls and subscription", () => {
  it("allows the first 5 calls, then asks for payment", async () => {
    used = 4;
    await expect(assertCanCall(user())).resolves.toBeUndefined();
    used = 5;
    await expect(assertCanCall(user())).rejects.toMatchObject({ statusCode: 402 });
  });

  it("doesn't limit subscribers (including past_due grace) or admins", async () => {
    used = 50;
    for (const status of ["active", "trialing", "past_due"]) await expect(assertCanCall(user({ subscriptionStatus: status }))).resolves.toBeUndefined();
    await expect(assertCanCall(user({ email: "Boss@example.test" }))).resolves.toBeUndefined();
  });

  it("stops calls once a subscription is cancelled or unpaid", async () => {
    used = 9;
    for (const status of ["canceled", "unpaid", "incomplete_expired"]) {
      expect(isSubscribed(user({ subscriptionStatus: status }))).toBe(false);
      await expect(assertCanCall(user({ subscriptionStatus: status }))).rejects.toMatchObject({ statusCode: 402 });
    }
  });

  it("reports free calls left without going negative", async () => {
    used = 2;
    expect(await billingSummary(user())).toMatchObject({ available: true, subscribed: false, freeCalls: 5, freeLeft: 3, priceCents: 999 });
    used = 12;
    expect((await billingSummary(user())).freeLeft).toBe(0);
  });
});

describe("App Store and Google Play subscriptions", () => {
  const day = 86_400_000;
  const rc = (ent: Record<string, unknown> | null, sub: Record<string, unknown> = {}) => ({
    entitlements: ent ? { holdmenot_pro: { product_identifier: "holdmenot_monthly", ...ent } } : {},
    subscriptions: { holdmenot_monthly: { store: "app_store", unsubscribe_detected_at: null, billing_issues_detected_at: null, ...sub } },
    management_url: "https://apps.apple.com/account/subscriptions",
  }) as never;

  it("unlocks calls while the store entitlement is current, and stops after it expires", async () => {
    used = 30;
    const live = user({ storeExpiresAt: new Date(Date.now() + day) });
    expect(isSubscribed(live)).toBe(true);
    await expect(assertCanCall(live)).resolves.toBeUndefined();
    const lapsed = user({ storeExpiresAt: new Date(Date.now() - 1000) });
    expect(isSubscribed(lapsed)).toBe(false);
    await expect(assertCanCall(lapsed)).rejects.toMatchObject({ statusCode: 402 });
  });

  it("reads expiry, grace period, renewal and store from RevenueCat", () => {
    const exp = new Date(Date.now() - day).toISOString(), grace = new Date(Date.now() + 3 * day).toISOString();
    const f = storeFields(rc({ expires_date: exp, grace_period_expires_date: grace }, { billing_issues_detected_at: exp }));
    expect(f).toMatchObject({ storeSource: "app_store", storeProduct: "holdmenot_monthly", storeWillRenew: true, storeBillingIssue: true });
    expect(f.storeExpiresAt?.toISOString()).toBe(grace);
    expect(storeFields(rc({ expires_date: grace }, { store: "play_store", unsubscribe_detected_at: exp }))).toMatchObject({ storeSource: "play_store", storeWillRenew: false });
  });

  it("clears everything when the entitlement is gone", () => {
    expect(storeFields(rc(null))).toMatchObject({ storeSource: null, storeExpiresAt: null, storeWillRenew: false });
  });

  it("tells the app where a store subscription is managed", async () => {
    const s = await billingSummary(user({ storeExpiresAt: new Date(Date.now() + day), storeSource: "play_store", storeWillRenew: true, storeManagementUrl: "https://play.google.com/x" }));
    expect(s).toMatchObject({ subscribed: true, source: "play_store", status: "active", cancelAtPeriodEnd: false, managementUrl: "https://play.google.com/x" });
  });
});

describe("texted replies", () => {
  it("reads decisions from numbers or words", () => {
    expect(parseReply("decision", "1").choice).toBe("accept");
    expect(parseReply("decision", "Yes!").choice).toBe("accept");
    expect(parseReply("decision", "2").choice).toBe("counter");
    expect(parseReply("decision", "no").choice).toBe("counter");
    expect(parseReply("decision", "3").choice).toBe("takeover");
    expect(parseReply("decision", "4").choice).toBe("end");
    expect(parseReply("decision", "only if they waive the fee")).toEqual({ choice: "reply", note: "only if they waive the fee" });
  });

  it("passes info replies through as text, but JOIN connects the user", () => {
    expect(parseReply("info", " 4417 ")).toEqual({ choice: "reply", note: "4417" });
    expect(parseReply("code", "123456")).toEqual({ choice: "reply", note: "123456" });
    expect(parseReply("info", "1")).toEqual({ choice: "reply", note: "1" }); // a party size of 1, not "accept"
    expect(parseReply("info", "JOIN").choice).toBe("takeover");
    expect(parseReply("info", "call me").choice).toBe("takeover");
  });
});

describe("carrier keywords", async () => {
  const { keyword } = await import("../src/services/messaging.ts");
  it("spots STOP and HELP so they never reach a call", () => {
    for (const w of ["STOP", "stop.", "Unsubscribe", "CANCEL", "end", "quit"]) expect(keyword(w)).toBe("stop");
    expect(keyword("HELP")).toBe("help");
    expect(keyword("START")).toBe("start");
    expect(keyword("anything", "STOP")).toBe("stop");
    expect(keyword("4")).toBeNull();
    expect(keyword("stop by at 5pm")).toBeNull();
  });
});
