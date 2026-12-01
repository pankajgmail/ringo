import type { VoiceGender } from "@ringo/shared";
import { env } from "../env.ts";
import { retell, retellConfigured } from "./retell.ts";

/**
 * Turns the user's male / female choice into a Retell voice id. The list comes from Retell itself (cached for a day),
 * so we only ever send a voice the account can use: a voice id Retell doesn't know would make it reject the call.
 * RETELL_VOICE_MALE / RETELL_VOICE_FEMALE pin a specific voice; otherwise we pick an American ElevenLabs voice,
 * the same provider as the agents' default. If the lookup fails we send no override and the agent's own voice is used.
 */
const PREFERRED: Record<VoiceGender, string[]> = {
  male: ["11labs-Adrian", "11labs-Brian", "11labs-Andrew"],
  female: ["11labs-Grace", "11labs-Myra", "11labs-Anna", "11labs-Kate"],
};

type Voice = { voice_id: string; gender: string; provider: string; accent?: string };
let cache: { at: number; voices: Voice[] } | null = null;
const DAY = 24 * 60 * 60_000;

async function voices(): Promise<Voice[]> {
  if (cache && Date.now() - cache.at < DAY) return cache.voices;
  const list = (await retell.voice.list()) as Voice[];
  cache = { at: Date.now(), voices: list };
  return list;
}

/** Pure picker, exported for tests. */
export function pickVoice(list: Voice[], gender: VoiceGender, pinned?: string): string | undefined {
  const ids = new Set(list.map((v) => v.voice_id));
  if (pinned && ids.has(pinned)) return pinned;
  const preferred = PREFERRED[gender].find((id) => ids.has(id) && list.find((v) => v.voice_id === id)?.gender === gender);
  if (preferred) return preferred;
  const ofGender = list.filter((v) => v.gender === gender);
  const us = (v: Voice) => /americ|us\b/i.test(v.accent ?? "");
  return (ofGender.find((v) => v.provider === "elevenlabs" && us(v)) ?? ofGender.find((v) => v.provider === "elevenlabs") ?? ofGender[0])?.voice_id;
}

export async function voiceFor(gender: VoiceGender): Promise<string | undefined> {
  if (!retellConfigured) return undefined;
  try {
    return pickVoice(await voices(), gender, gender === "male" ? env.RETELL_VOICE_MALE : env.RETELL_VOICE_FEMALE);
  } catch (err) {
    console.warn("[voices] couldn't list Retell voices; using the agent's default voice", err);
    return undefined;
  }
}

/** Retell `agent_override` for the user's voice, or nothing. */
export async function voiceOverride(gender: VoiceGender) {
  const voice_id = await voiceFor(gender);
  return voice_id ? { agent_override: { agent: { voice_id } } } : {};
}
