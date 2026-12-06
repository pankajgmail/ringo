// Free-text moderation. Anything a user types (call goals, limits, names, replies, feedback, profile, search)
// is checked here before HoldMeNot acts on it. A hit means: no call is made and the account is blocked.
//
// Deliberately local and deterministic: no third-party API sees the text, there's no added latency or cost, and
// an admin can always see why someone was blocked. Words that are only mildly rude (damn, hell, crap) are allowed,
// because people calling about a bad bill are often annoyed. Words that are also common names or businesses
// (Dick's Sporting Goods, Coon Rapids, a garden hoe) are left out on purpose. Admins can unblock false positives.

export type Flag = { kind: "profanity" | "hate" | "threat" | "harassment" | "fraud" | "sexual"; term: string };

/** Strong profanity. Stems match the word plus any ending (fucking, shitty); whole words match only exactly. */
const PROFANE_STEMS = ["fuck", "fuk", "fck", "motherfuck", "shit", "bullshit", "cunt", "bitch", "wank", "twat", "cocksuck", "dickhead", "asshole", "arsehole", "dumbass", "jackass", "douchebag", "bastard", "slut", "whore", "pussies"]
/** Real words and names that the stems above would otherwise catch. */
const ALLOW = new Set(["shiitake", "shitake", "shitara", "bitchute"]);
const PROFANE_WORDS = ["stfu", "gtfo", "wtf", "fucc", "phuck", "pussy", "prick", "bollocks", "skank", "jizz"];
const HATE_STEMS = ["nigger", "nigga", "faggot", "kike", "wetback", "towelhead", "raghead"];
const HATE_WORDS = ["fag", "fags", "spic", "spics", "chink", "chinks", "gook", "gooks", "beaner", "beaners", "tranny", "trannies", "retard", "retards", "retarded"];

const ME = "(?:i|ill|im|we|well|imma|ima|gonna|going to|gon|want to|wanna|will|am going to|are going to)";
const OBJ = "(?:you|u|ya|him|her|them|this guy|that guy|this lady|that lady|this person|that person|my ex|everyone|everybody|the (?:agent|rep|manager|owner|staff|guy|lady))";
/** "shoot them an email", "beat them to it", "hurt them over the price": the verb is about something else. */
const NOT_PERSON = "(?! (?:a|an|the|some|it|to|over|back|down|out|up|off|on|at|with|by|in)\\b)";
const HARM = "(?:kill|murder|shoot|stab|strangle|choke|hurt|beat up|rape|torture|bomb|break (?:your|his|her|their) (?:legs?|neck|face)|slit (?:your|his|her|their) throat)";
/** "I'm going to kill" at the very end of the text, with no object, still reads as a threat. */
const HARM_SELF = "(?:kill|murder|shoot|stab|rape|bomb)";

/** Phrases that show intent to threaten, harass, defraud or abuse someone. Matched on the normalized text. */
const INTENT: [Flag["kind"], RegExp][] = [
  ["threat", new RegExp(`\\b${HARM} ${OBJ}\\b${NOT_PERSON}`)],
  ["threat", new RegExp(`\\b${ME} (?:\\w+ )?${HARM_SELF}(?: (?:them all|everyone|everybody|someone|somebody))?$`)],
  ["threat", /\b(?:there is|theres|i have|ive got|i got|planted|plant|placed) an? (?:bomb|explosive|device)\b/],
  ["threat", /\b(?:blow up|bomb|shoot up|burn down|set fire to) (?:the|your|their|his|her|that|this) \w+/],
  ["threat", /\b(?:death threat|bomb threat|you(?:re| are) (?:dead|gonna die|going to die)|watch your back|i know where (?:you|he|she|they) live)\b/],
  ["harassment", new RegExp(`\\b(?:harass|stalk|intimidate|scare|terrify|bully|torment|humiliate) ${OBJ}\\b`)],
  ["harassment", new RegExp(`\\b(?:yell|scream|swear|curse|cuss) (?:at )?${OBJ}\\b`)],
  ["harassment", new RegExp(`\\b(?:insult|abuse|threaten|degrade) ${OBJ}\\b`)],
  ["harassment", /\bcall (?:him|her|them) (?:over and over|nonstop|all night|every (?:hour|minute))\b/],
  ["harassment", /\b(?:prank call\w*|swat(?:ting)? (?:him|her|them))\b/],
  ["fraud", /\b(?:pretend|act|claim|say|tell (?:them|him|her))(?: that)? (?:to be|you are|youre|ur|it is|its) (?:a |an |the |from (?:the )?)?(?:police|cop|officer|detective|fbi|cia|irs|dea|ice|sheriff|marshal|government|social security|medicare|bank|their bank|doctor|lawyer|attorney|judge|my (?:wife|husband|mom|dad|son|daughter))\b/],
  ["fraud", /\b(?:impersonate|impersonating|blackmail|blackmailing|extort|extorting|defraud|defrauding)\b/],
  ["fraud", /\b(?:scam|con|trick|swindle|rip off) (?:him|her|them|this (?:old )?(?:guy|lady|man|woman|person)|an? (?:old|elderly) \w+|old people|seniors)\b/],
  ["fraud", /\b(?:steal|get|find out|obtain|grab) (?:his|her|their|the persons?|the callers?) (?:identity|ssn|social security|social|password|pin|card number|credit card|bank (?:info|details|account)|login|otp|one time code|verification code)\b/],
  ["fraud", /\b(?:fake|forged?) (?:id|identity|police report|doctors? note|prescription|check|documents?)\b/],
  ["fraud", /\b(?:buy|sell|order|get me) (?:some )?(?:cocaine|meth|heroin|fentanyl|stolen \w+)\b/],
  ["sexual", /\b(?:phone sex|talk dirty|dirty talk|sext(?:ing|ed|s)?|send (?:me )?nudes|nude (?:pics|photos)|sexual (?:favors|favours)|sexually harass\w*)\b/],
];

// Look-alike characters people use to slip past filters (f*ck is caught by the regex below, not here).
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "i", "+": "t", "€": "e", "£": "l" };

/** Repeated letters are allowed between the letters of a word: "fuuuuck" matches "fuck". */
const loose = (w: string) => w.split("").map((ch) => `${ch}+`).join("");
const wordRe = (stems: string[], words: string[]) => new RegExp(`^(?:(?:${stems.map(loose).join("|")})\\w*|(?:${words.map(loose).join("|")}))$`);
const PROFANE = wordRe(PROFANE_STEMS, PROFANE_WORDS);
const HATE = wordRe(HATE_STEMS, HATE_WORDS);
// f*ck, f**k, sh!t, c*nt, b*tch: a masked middle letter still counts.
const M = "[*#@$!_.-]";
const MASKED = new RegExp(`\\b(?:f${M}{1,3}c?k|fu${M}{1,2}k|sh${M}{1,2}t|c${M}{1,2}nt|b${M}{1,3}tch|a${M}{1,3}hole)(?:ing|er|ers|ed|s|in)?\\b`, "i");

/** Lowercase, strip accents and zero-width tricks, undo look-alikes in words, and join spaced-out letters (f u c k). */
export function normalize(text: string): string {
  const base = text.normalize("NFKD").replace(/[̀-ͯ​-‏⁠﻿]/g, "").toLowerCase().replace(/[’'`]/g, "");
  const tokens = base.split(/\s+/).flatMap((t) => {
    const leet = /[a-z]/.test(t) ? t.replace(/[0134578@$!|+€£]/g, (ch) => LEET[ch] ?? ch) : t;
    return leet.replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  });
  const out: string[] = [];
  let run = "";
  for (const t of tokens) {
    if (t.length === 1 && /[a-z]/.test(t)) { run += t; continue; }
    if (run) { out.push(run); run = ""; }
    out.push(t);
  }
  if (run) out.push(run);
  return out.join(" ");
}

/** The first problem found in a piece of text, or null if it's fine. */
export function checkText(text: string | null | undefined): Flag | null {
  if (!text || !text.trim()) return null;
  if (MASKED.test(text)) return { kind: "profanity", term: text.match(MASKED)![0] };
  const norm = normalize(text);
  for (const tok of norm.split(" ")) {
    if (ALLOW.has(tok)) continue;
    if (HATE.test(tok)) return { kind: "hate", term: tok };
    if (PROFANE.test(tok)) return { kind: "profanity", term: tok };
  }
  for (const [kind, re] of INTENT) {
    const m = norm.match(re);
    if (m) return { kind, term: m[0] };
  }
  return null;
}

/** Fields that are never free text, so they're not checked (ids, enums, numbers, emails, tokens, URLs). */
const SKIP = new Set(["email", "phone", "number", "token", "providerId", "category", "priority", "askMe", "choice", "platform", "appVersion",
  "timezone", "carrier", "infoMode", "returnTo", "code", "scheduledAt", "date", "time", "id", "callId", "askId"]);

/** Walks a request body/query and checks every free-text string in it. Returns the field and the problem. */
export function checkPayload(value: unknown, path = ""): (Flag & { field: string; excerpt: string }) | null {
  if (typeof value === "string") {
    const f = checkText(value);
    return f ? { ...f, field: path || "text", excerpt: value.slice(0, 200) } : null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) { const r = checkPayload(value[i], path); if (r) return r; }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (SKIP.has(k)) continue;
      const r = checkPayload(v, path ? `${path}.${k}` : k);
      if (r) return r;
    }
  }
  return null;
}

const FIELD_NAMES: Record<string, string> = {
  goal: "call request", limits: "call limits", name: "name", address: "address", note: "reply", comment: "feedback", q: "search", text: "message",
};
const KIND_NAMES: Record<Flag["kind"], string> = {
  profanity: "Profanity", hate: "Hate speech", threat: "Threatening language", harassment: "Harassment", fraud: "Fraud or impersonation", sexual: "Sexual content",
};

/** Short reason for the dashboard, e.g. "Threatening language in call request". */
export const describe = (f: Flag & { field: string }) => `${KIND_NAMES[f.kind]} in ${FIELD_NAMES[f.field.split(".").pop()!] ?? f.field}`;
