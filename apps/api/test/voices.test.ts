import { beforeEach, describe, expect, it, vi } from "vitest";

Object.assign(process.env, {
  PUBLIC_URL: "https://example.test", DATABASE_URL: "postgres://x", RETELL_API_KEY: "k",
  DEV_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"), KMS_KEY_ID: "", RETELL_VOICE_FEMALE: "",
});

const list = vi.fn();
vi.mock("../src/services/retell.ts", () => ({ retellConfigured: true, retell: { voice: { list } } }));

const { pickVoice, voiceOverride } = await import("../src/services/voices.ts");

const V = [
  { voice_id: "11labs-Adrian", gender: "male", provider: "elevenlabs", accent: "American" },
  { voice_id: "11labs-Grace", gender: "female", provider: "elevenlabs", accent: "American" },
  { voice_id: "openai-Nova", gender: "female", provider: "openai" },
  { voice_id: "cartesia-Rob", gender: "male", provider: "cartesia" },
];

describe("pickVoice", () => {
  it("uses the preferred voice of the right gender", () => {
    expect(pickVoice(V, "male")).toBe("11labs-Adrian");
    expect(pickVoice(V, "female")).toBe("11labs-Grace");
  });
  it("honours a pinned voice only if Retell has it", () => {
    expect(pickVoice(V, "female", "openai-Nova")).toBe("openai-Nova");
    expect(pickVoice(V, "female", "11labs-Gone")).toBe("11labs-Grace");
  });
  it("falls back to any voice of that gender, never the other gender", () => {
    const only = V.filter((v) => v.voice_id !== "11labs-Grace");
    expect(pickVoice(only, "female")).toBe("openai-Nova");
    expect(pickVoice(V.filter((v) => v.gender === "male"), "female")).toBeUndefined();
  });
});

describe("voiceOverride", () => {
  beforeEach(() => list.mockReset());
  it("builds Retell's per-call agent_override, and caches the voice list", async () => {
    list.mockResolvedValue(V);
    expect(await voiceOverride("female")).toEqual({ agent_override: { agent: { voice_id: "11labs-Grace" } } });
    expect(await voiceOverride("male")).toEqual({ agent_override: { agent: { voice_id: "11labs-Adrian" } } });
    expect(list).toHaveBeenCalledTimes(1);
  });
});
