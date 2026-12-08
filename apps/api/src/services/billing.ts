import Stripe from "stripe";
import { and, eq, isNotNull, ne, or, sql } from "drizzle-orm";
import { FREE_CALLS, PLAN_PRICE_CENTS } from "@ringo/shared";
import { db, schema } from "../db/client.ts";
import { env } from "../env.ts";
import { audit } from "../lib/audit.ts";
import type { User } from "../lib/auth.ts";
import { isAdmin } from "../lib/auth.ts";

// Web: subscriptions with Stripe Checkout (hosted payment page) and the Customer Portal (change card, cancel).
// Card details never touch Ringo. The plan is created inline (price_data), so there's nothing to set up in the
// Stripe dashboard beyond the API key and the webhook. Status is kept in sync by /v1/webhooks/stripe.
// Phone apps: App Store / Google Play in-app purchase through RevenueCat (Apple and Google require it), synced by
// /v1/webhooks/revenuecat and /v1/billing/store/sync. Either kind of subscription unlocks calls on every platform.

export const stripe = env.STRIPE_SECRET_KEY ? new Stripe(env.STRIPE_SECRET_KEY) : null;
/** In-app purchases (App Store, Google Play) go through RevenueCat. The phone apps only ever sell this way. */
export const storeConfigured = () => !!env.REVENUECAT_SECRET_KEY;
export const billingConfigured = () => !!stripe || storeConfigured();

/** Statuses that keep calling switched on. past_due gets the grace period while Stripe retries the card. */
const PAYING = new Set(["active", "trialing", "past_due"]);
type SubFields = Pick<User, "subscriptionStatus"> & Partial<Pick<User, "storeExpiresAt">>;
const storeActive = (u: SubFields, now = Date.now()) => !!u.storeExpiresAt && u.storeExpiresAt.getTime() > now;
/** Subscribed through Stripe (web) or the App Store / Google Play: either one unlocks calls everywhere. */
export const isSubscribed = (u: SubFields) => PAYING.has(u.subscriptionStatus ?? "") || storeActive(u);

export class PaymentRequired extends Error {
  statusCode = 402;
  constructor() {
    super(`You've used your ${FREE_CALLS} free calls. Subscribe to keep HoldMeNot calling for you.`);
  }
}

/** Outbound calls that count toward the free allowance: everything except calls cancelled before they dialled. */
export async function callsUsed(userId: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.outCalls).where(and(
    eq(schema.outCalls.userId, userId),
    or(ne(schema.outCalls.status, "cancelled"), isNotNull(schema.outCalls.startedAt)),
  ));
  return r?.n ?? 0;
}

/** Throws PaymentRequired if this user can't start another outbound call. Billing off or admin: no limit. */
export async function assertCanCall(u: User) {
  if (!billingConfigured() || isAdmin(u) || isSubscribed(u)) return;
  if ((await callsUsed(u.id)) >= FREE_CALLS) throw new PaymentRequired();
}

/** What the app shows on the Plan card and the home screen. */
export async function billingSummary(u: User) {
  const used = await callsUsed(u.id);
  const viaStore = storeActive(u);
  const viaStripe = PAYING.has(u.subscriptionStatus ?? "");
  return {
    available: billingConfigured(),
    /** Which checkouts exist: Stripe on the web, RevenueCat in the phone apps. */
    stripe: !!stripe,
    store: storeConfigured(),
    subscribed: isSubscribed(u) || isAdmin(u),
    /** Where the active subscription was bought, so the app sends people to the right place to manage it. */
    source: viaStripe ? "stripe" : viaStore ? u.storeSource : null,
    status: viaStore && !viaStripe ? (u.storeBillingIssue ? "past_due" : "active") : u.subscriptionStatus,
    renewsAt: (viaStore && !viaStripe ? u.storeExpiresAt : u.subscriptionPeriodEnd)?.toISOString() ?? null,
    cancelAtPeriodEnd: viaStore && !viaStripe ? !u.storeWillRenew : u.subscriptionCancelAtPeriodEnd,
    managementUrl: viaStore ? u.storeManagementUrl : null,
    freeCalls: FREE_CALLS,
    freeLeft: Math.max(0, FREE_CALLS - used),
    priceCents: PLAN_PRICE_CENTS,
  };
}

async function customerFor(u: User) {
  if (u.stripeCustomerId) return u.stripeCustomerId;
  const c = await stripe!.customers.create({ email: u.email, name: u.name || undefined, metadata: { userId: u.id } }, { idempotencyKey: `customer-${u.id}` });
  await db.update(schema.users).set({ stripeCustomerId: c.id }).where(eq(schema.users.id, u.id));
  return c.id;
}

/** A Stripe Checkout page for the monthly plan. */
export async function checkoutUrl(u: User, returnTo: string) {
  const customer = await customerFor(u);
  const s = await stripe!.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: u.id,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: "usd", unit_amount: PLAN_PRICE_CENTS, recurring: { interval: "month" },
        product_data: { name: "HoldMeNot monthly", description: "HoldMeNot makes and answers calls for you." },
      },
    }],
    subscription_data: { metadata: { userId: u.id } },
    allow_promotion_codes: true,
    success_url: withParam(returnTo, "billing", "success"),
    cancel_url: withParam(returnTo, "billing", "cancelled"),
  });
  if (!s.url) throw new Error("Stripe didn't return a checkout URL");
  return s.url;
}

/** Stripe's Customer Portal: update the card, see invoices, cancel. */
export async function portalUrl(u: User, returnTo: string) {
  const s = await stripe!.billingPortal.sessions.create({ customer: await customerFor(u), return_url: returnTo });
  return s.url;
}

const withParam = (url: string, k: string, v: string) => {
  const u = new URL(url);
  u.searchParams.set(k, v);
  return u.toString();
};

/** Copies a subscription's state onto the user it belongs to. */
async function syncSubscription(sub: Stripe.Subscription) {
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const end = sub.items.data[0]?.current_period_end;
  const [u] = await db.update(schema.users).set({
    subscriptionId: sub.id, subscriptionStatus: sub.status,
    subscriptionPeriodEnd: end ? new Date(end * 1000) : null, subscriptionCancelAtPeriodEnd: sub.cancel_at_period_end,
  }).where(eq(schema.users.stripeCustomerId, customer)).returning({ id: schema.users.id });
  if (u) await audit(u.id, "billing.subscription", { status: sub.status });
}

/** Handles a verified Stripe webhook event. Always re-reads the subscription, so out-of-order events can't regress it. */
export async function handleStripeEvent(e: Stripe.Event) {
  switch (e.type) {
    case "checkout.session.completed": {
      const s = e.data.object;
      const customer = typeof s.customer === "string" ? s.customer : s.customer?.id;
      if (s.client_reference_id && customer) {
        await db.update(schema.users).set({ stripeCustomerId: customer }).where(and(eq(schema.users.id, s.client_reference_id), sql`${schema.users.stripeCustomerId} is null`));
      }
      const subId = typeof s.subscription === "string" ? s.subscription : s.subscription?.id;
      if (subId) await syncSubscription(await stripe!.subscriptions.retrieve(subId));
      return;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.paused":
    case "customer.subscription.resumed":
      await syncSubscription(await stripe!.subscriptions.retrieve(e.data.object.id));
      return;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rcUrl = (id: string) => `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(id)}`;

type RcSubscriber = {
  entitlements?: Record<string, { expires_date: string | null; grace_period_expires_date?: string | null; product_identifier?: string }>;
  subscriptions?: Record<string, { store?: string; unsubscribe_detected_at?: string | null; billing_issues_detected_at?: string | null }>;
  management_url?: string | null;
};

/** Turns RevenueCat's customer record into the columns HoldMeNot keeps. Exported for tests. */
export function storeFields(sub: RcSubscriber, entitlement = env.REVENUECAT_ENTITLEMENT) {
  const ent = sub.entitlements?.[entitlement];
  if (!ent) return { storeSource: null, storeProduct: null, storeExpiresAt: null, storeWillRenew: false, storeBillingIssue: false, storeManagementUrl: null };
  const times = [ent.expires_date, ent.grace_period_expires_date].filter((d): d is string => !!d).map((d) => new Date(d).getTime());
  // No expiry at all means a non-expiring grant (e.g. a promotional entitlement from the RevenueCat dashboard).
  const expires = ent.expires_date === null ? new Date("9999-12-31T00:00:00Z") : new Date(Math.max(...times));
  const s = ent.product_identifier ? sub.subscriptions?.[ent.product_identifier] : undefined;
  return {
    storeSource: s?.store ?? null,
    storeProduct: ent.product_identifier ?? null,
    storeExpiresAt: expires,
    storeWillRenew: !!s && !s.unsubscribe_detected_at,
    storeBillingIssue: !!s?.billing_issues_detected_at,
    storeManagementUrl: sub.management_url ?? null,
  };
}

/**
 * Re-reads a user's in-app subscription from RevenueCat and saves it. Webhooks only say "something changed", so
 * the REST record is always the source of truth (out-of-order or replayed events can't give anyone free calls).
 */
export async function syncStore(userId: string) {
  if (!storeConfigured() || !UUID.test(userId)) return null;
  const r = await fetch(rcUrl(userId), { headers: { Authorization: `Bearer ${env.REVENUECAT_SECRET_KEY}` } });
  if (!r.ok) throw new Error(`RevenueCat ${r.status}`);
  const { subscriber } = (await r.json()) as { subscriber: RcSubscriber };
  const fields = storeFields(subscriber);
  const [u] = await db.update(schema.users).set(fields).where(eq(schema.users.id, userId)).returning({ id: schema.users.id });
  if (u) await audit(u.id, "billing.store", { source: fields.storeSource, expires: fields.storeExpiresAt?.toISOString() ?? null });
  return fields;
}

/** A RevenueCat webhook event: re-sync every HoldMeNot user it mentions (TRANSFER names two). */
export async function handleStoreEvent(e: { type?: string; app_user_id?: string; original_app_user_id?: string; aliases?: string[]; transferred_from?: string[]; transferred_to?: string[] }) {
  if (e.type === "TEST") return;
  const ids = new Set([e.app_user_id, e.original_app_user_id, ...(e.aliases ?? []), ...(e.transferred_from ?? []), ...(e.transferred_to ?? [])]
    .filter((id): id is string => !!id && UUID.test(id)));
  for (const id of ids) await syncStore(id);
}

/** Account deletion: stop billing straight away. The Stripe customer is deleted too (Stripe keeps its own legal records). */
export async function cancelBilling(u: Pick<User, "id" | "stripeCustomerId">) {
  if (stripe && u.stripeCustomerId) await stripe.customers.del(u.stripeCustomerId).catch(() => undefined); // deleting a customer cancels their subscriptions
  // App Store / Google Play subscriptions can only be cancelled by the person in their store account (the app tells
  // them so before deleting). RevenueCat's copy of their purchase data is deleted here.
  if (storeConfigured() && UUID.test(u.id)) {
    await fetch(rcUrl(u.id), { method: "DELETE", headers: { Authorization: `Bearer ${env.REVENUECAT_SECRET_KEY}` } }).catch(() => undefined);
  }
}
