import { Linking, Platform } from "react-native";
import Purchases, { type PurchasesPackage } from "react-native-purchases";

// App Store / Google Play in-app subscriptions, through RevenueCat. Apple and Google require digital
// subscriptions sold inside the app to use their own payment, so the phone apps never show Stripe.
// The RevenueCat customer id is the HoldMeNot user id, so the server can look the purchase up.

const KEY = Platform.select({
  ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
  android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
  default: undefined,
}) ?? "";

/** In-app purchase works in this build: a phone app with a RevenueCat key. */
export const storeEnabled = Platform.OS !== "web" && !!KEY;
export const storeName = Platform.OS === "ios" ? "App Store" : "Google Play";

let configuredFor: string | null = null;

/** Sets up RevenueCat for this signed-in user (once per user). */
async function ready(userId: string) {
  if (!storeEnabled) throw new Error("In-app purchases aren't available in this build.");
  if (!configuredFor) Purchases.configure({ apiKey: KEY, appUserID: userId });
  else if (configuredFor !== userId) await Purchases.logIn(userId);
  configuredFor = userId;
}

/** The monthly plan from the store, with the price in the user's own currency. */
export async function monthlyPackage(userId: string): Promise<PurchasesPackage | null> {
  await ready(userId);
  const o = await Purchases.getOfferings();
  const pkgs = o.current?.availablePackages ?? [];
  return o.current?.monthly ?? pkgs[0] ?? null;
}

const cancelled = (e: unknown) => !!(e as { userCancelled?: boolean } | null)?.userCancelled;

/** Buys the plan. Returns false if the person closed the store sheet. */
export async function buy(userId: string, pkg: PurchasesPackage) {
  await ready(userId);
  try {
    await Purchases.purchasePackage(pkg);
    return true;
  } catch (e) {
    if (cancelled(e)) return false;
    throw e;
  }
}

/** "Restore purchases" (required by Apple): re-links a subscription bought on this store account. */
export async function restore(userId: string) {
  await ready(userId);
  await Purchases.restorePurchases();
}

/** Opens the store's own subscription page, where people change or cancel. */
export async function manageInStore(url?: string | null) {
  const fallback = Platform.OS === "ios" ? "https://apps.apple.com/account/subscriptions" : "https://play.google.com/store/account/subscriptions";
  await Linking.openURL(url || fallback);
}
