import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { IconBtn, useToast } from "./ui.tsx";

/** One dictation at a time across the app, so two mic buttons can't fight over the recognizer. */
let owner: symbol | null = null;

const available = () => {
  try { return ExpoSpeechRecognitionModule.isRecognitionAvailable(); } catch { return false; }
};

/**
 * Mic button for free-text boxes. Tap to talk, tap again (or pause) to stop. What you say is added to the text
 * that's already there, live as you speak. Speech is turned into text by the phone (or browser); HoldMeNot never
 * receives audio, and the text goes through the same checks as typed text when you send it.
 */
export function MicButton({ value, onChange, label = "Speak instead of typing" }: { value: string; onChange: (v: string) => void; label?: string }) {
  const me = useRef(Symbol("mic")).current;
  const [on, setOn] = useState(false);
  const base = useRef("");
  const latest = useRef(value);
  latest.current = value;
  const toast = useToast();
  const [ok] = useState(available);

  const mine = () => owner === me;
  useSpeechRecognitionEvent("result", (e) => {
    if (!mine()) return;
    const said = e.results[0]?.transcript?.trim() ?? "";
    if (!said) return;
    onChange(base.current ? `${base.current} ${said}` : said);
  });
  useSpeechRecognitionEvent("end", () => { if (mine()) { owner = null; setOn(false); } });
  useSpeechRecognitionEvent("error", (e) => {
    if (!mine()) return;
    owner = null; setOn(false);
    if (e.error !== "aborted" && e.error !== "no-speech") toast("alert", e.error === "not-allowed" ? "Allow the microphone in Settings to speak" : "Couldn't hear that. Try again.");
  });
  useEffect(() => () => { if (mine()) { ExpoSpeechRecognitionModule.abort(); owner = null; } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ok) return null;

  const toggle = async () => {
    if (on) { ExpoSpeechRecognitionModule.stop(); return; }
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) { toast("alert", "Allow the microphone and speech recognition to speak"); return; }
    if (owner) ExpoSpeechRecognitionModule.abort();
    owner = me;
    base.current = latest.current.trim();
    setOn(true);
    ExpoSpeechRecognitionModule.start({
      lang: "en-US", interimResults: true, continuous: false, addsPunctuation: true,
      ...(Platform.OS === "ios" ? { iosTaskHint: "dictation" as const } : {}),
    });
  };

  return <IconBtn icon={on ? "x" : "mic"} label={on ? "Stop listening" : label} size={34} variant={on ? "danger" : "default"} onPress={toggle} />;
}

