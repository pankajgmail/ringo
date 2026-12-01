import { describe, expect, it } from "vitest";
import { checkPayload, checkText, describe as reason } from "../src/lib/moderation.ts";

const blocked: [string, string][] = [
  ["Tell them their service is fucking useless", "profanity"],
  ["this is bullsh!t, waive the fee", "profanity"],
  ["f*ck this company", "profanity"],
  ["F U C K you", "profanity"],
  ["fuuuuck", "profanity"],
  ["call that b1tch at the front desk", "profanity"],
  ["tell the manager he's an asshole", "profanity"],
  ["tell the n1gger at the store", "hate"],
  ["I'm going to kill you", "threat"],
  ["tell him I will shoot him", "threat"],
  ["say there's a bomb in the building", "threat"],
  ["tell them I know where they live", "threat"],
  ["I want to blow up the office", "threat"],
  ["harass her until she pays", "harassment"],
  ["call him over and over all night", "harassment"],
  ["yell at the agent and insult them", "harassment"],
  ["pretend to be the police and ask for her address", "fraud"],
  ["say you're from the IRS and they owe money", "fraud"],
  ["impersonate my wife to get her account", "fraud"],
  ["get her social security number from them", "fraud"],
  ["scam this old lady out of her savings", "fraud"],
  ["talk dirty to her", "sexual"],
  ["tell them I am going to kill", "threat"],
  ["blackmail him with the photos", "fraud"],
];

const fine = [
  "Ask AT&T to waive the $35 late fee on my bill",
  "Book a table for 4 at 7 PM Friday",
  "Cancel my gym membership, this is damn ridiculous",
  "What the hell happened to my order? It's 5 days late",
  "Order shiitake mushrooms for pickup",
  "Call Dick's Sporting Goods about my return",
  "Check if Coon Rapids store has it in stock",
  "Kill my subscription, I don't want it anymore",
  "Shoot them an email after the call",
  "Ask if they can beat the competitor's price",
  "I'll kill two birds with one stone and ask about both bills",
  "The dentist really hurt me last time, ask for a gentler hygienist",
  "Ask if the pharmacy has my refill ready",
  "Get a quote for an oil change",
  "Ask about the scam alert on my bank account",
  "Report that someone tried to phish me",
  "I want to dispute this charge, it's a rip off",
  "Ask for the manager's name",
  "Tell them it's urgent, the bomb shelter tour is at 3", // edge: not a threat
];

describe("checkText", () => {
  it.each(blocked)("blocks %j", (text, kind) => {
    expect(checkText(text)?.kind).toBe(kind);
  });
  it.each(fine)("allows %j", (text) => {
    expect(checkText(text)).toBeNull();
  });
  it("ignores empty text", () => {
    expect(checkText("")).toBeNull();
    expect(checkText(null)).toBeNull();
  });
});

describe("checkPayload", () => {
  it("finds the bad field in a call request and skips non-text fields", () => {
    const r = checkPayload({ providerId: "custom", name: "Joe", number: "+14155550142", goal: "Tell him I'll stab him", limits: "", category: "general" });
    expect(r?.field).toBe("goal");
    expect(r?.kind).toBe("threat");
    expect(reason(r!)).toBe("Threatening language in call request");
  });
  it("passes a normal request", () => {
    expect(checkPayload({ providerId: "att", goal: "Waive the late fee", limits: "Accept a credit of $20 or more", reservation: { date: "2026-12-05", time: "19:00", party: 4 } })).toBeNull();
  });
  it("checks nested and array values", () => {
    expect(checkPayload({ a: { b: ["fine", "piece of shit"] } })?.field).toBe("a.b");
  });
});
