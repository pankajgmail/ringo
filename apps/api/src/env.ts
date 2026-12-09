import { z } from "zod";

/** Optional secret: Parameter Store can't hold an empty string, so "-" means "not set". */
const optional = z.string().default("").transform((v) => (v.trim() === "-" ? "" : v.trim()));
const bool = z.enum(["true", "false"]).default("false").transform((v) => v === "true");

const Env = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().default(8080),
    PUBLIC_URL: z.url(),
    DATABASE_URL: z.string().min(1),
    COGNITO_USER_POOL_ID: z.string().default(""),
    COGNITO_CLIENT_ID: z.string().default(""),
    AUTH_DEV_BYPASS: bool,
    KMS_KEY_ID: z.string().default(""),
    DEV_ENCRYPTION_KEY: z.string().default(""),
    /** Empty until Retell is set up: the API still starts, but calls and Retell webhooks are refused. */
    RETELL_API_KEY: z.string().default(""),
    RETELL_OUTBOUND_AGENT_ID: z.string().default(""),
    RETELL_BOOKING_AGENT_ID: z.string().default(""),
    RETELL_INBOUND_AGENT_ID: z.string().default(""),
    /** Optional: pin the exact Retell voice used for each choice in Settings. */
    RETELL_VOICE_MALE: z.string().default(""),
    RETELL_VOICE_FEMALE: z.string().default(""),
    TWILIO_ACCOUNT_SID: z.string().default(""),
    TWILIO_AUTH_TOKEN: z.string().default(""),
    TWILIO_VERIFY_SERVICE_SID: z.string().default(""),
    TWILIO_SIP_TRUNK_SID: z.string().default(""),
    TWILIO_TERMINATION_URI: z.string().default(""),
    TWILIO_SIP_USERNAME: z.string().default(""),
    TWILIO_SIP_PASSWORD: z.string().default(""),
    DEFAULT_FROM_NUMBER: z.string().default(""),
    /** Number HoldMeNot texts questions from (SMS). Defaults to DEFAULT_FROM_NUMBER. US 10DLC numbers need A2P registration to deliver. */
    TWILIO_SMS_FROM: z.string().default(""),
    /** WhatsApp sender, e.g. "whatsapp:+14155238886" (Twilio sandbox) or an approved WhatsApp Business number. Empty: WhatsApp off. */
    TWILIO_WHATSAPP_FROM: z.string().default(""),
    /** Sandbox join phrase shown in Settings ("join some-words"); empty for a production sender. */
    TWILIO_WHATSAPP_JOIN: z.string().default(""),
    /** Stripe (subscriptions). Empty: billing off and calls aren't limited. */
    STRIPE_SECRET_KEY: optional,
    STRIPE_WEBHOOK_SECRET: optional,
    /** RevenueCat (App Store and Google Play in-app subscriptions). Secret API key (sk_…) and the webhook's Authorization value. */
    REVENUECAT_SECRET_KEY: optional,
    REVENUECAT_WEBHOOK_AUTH: optional,
    /** RevenueCat entitlement that unlocks unlimited calls. */
    REVENUECAT_ENTITLEMENT: z.string().default("holdmenot_pro"),
    /** Google Places API (New) key for business search. Empty: only the built-in national brands are searchable. */
    GOOGLE_PLACES_API_KEY: z.string().default(""),
    /** Google OAuth web client used to connect Google Calendar (the same client Cognito uses for sign-in). */
    GOOGLE_OAUTH_CLIENT_ID: z.string().default(""),
    GOOGLE_OAUTH_CLIENT_SECRET: z.string().default(""),
    /** Comma-separated extra browser origins allowed by CORS, e.g. a custom app domain. */
    EXTRA_WEB_ORIGINS: z.string().default("").transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean)),
    /** Comma-separated emails that can open the admin dashboard (sign-ups, call stats). */
    ADMIN_EMAILS: z.string().default("").transform((v) => v.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)),
    /** Cap on assistant numbers HoldMeNot buys (each is a monthly Twilio + Retell charge). */
    MAX_RINGO_NUMBERS: z.coerce.number().default(25),
    MAX_CALL_MINUTES: z.coerce.number().default(120),
    MAX_CONCURRENT_CALLS_PER_USER: z.coerce.number().default(2),
  })
  .superRefine((e, ctx) => {
    if (e.NODE_ENV === "production") {
      if (e.AUTH_DEV_BYPASS) ctx.addIssue({ code: "custom", message: "AUTH_DEV_BYPASS must be false in production" });
      if (!e.KMS_KEY_ID) ctx.addIssue({ code: "custom", message: "KMS_KEY_ID is required in production" });
      if (!e.COGNITO_USER_POOL_ID || !e.COGNITO_CLIENT_ID) ctx.addIssue({ code: "custom", message: "Cognito config is required in production" });
    } else if (!e.KMS_KEY_ID && !e.DEV_ENCRYPTION_KEY) {
      ctx.addIssue({ code: "custom", message: "Set DEV_ENCRYPTION_KEY (openssl rand -base64 32) or KMS_KEY_ID" });
    }
  });

// On AWS the stack passes the RDS endpoint as DB_* vars and the password from Parameter Store; build DATABASE_URL from them.
function databaseUrl(): string | undefined {
  const e = process.env;
  if (e.DATABASE_URL) return e.DATABASE_URL;
  if (!e.DB_HOST || !e.DB_PASSWORD) return undefined;
  return `postgres://${encodeURIComponent(e.DB_USER ?? "ringo")}:${encodeURIComponent(e.DB_PASSWORD)}@${e.DB_HOST}:${e.DB_PORT ?? 5432}/${e.DB_NAME ?? "ringo"}`;
}

// Parameter Store can't hold empty strings, so `unset` is the placeholder for "not configured yet".
const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== "unset"));

export const env = Env.parse({ ...raw, DATABASE_URL: databaseUrl() });
export type AppEnv = typeof env;
