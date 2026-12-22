import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { englishDictation, type VoicePhase } from "./voice-recognition";
import { insertSpeech, spokenText, type VoiceField } from "./voice-text";
import "./voice-input.css";

type VoiceProps = {
  targetId: string;
  onChange: (text: string) => void;
  onListeningChange: (active: boolean) => void;
  disabled?: boolean;
  field?: VoiceField;
};

const fallback = "You can type or use Windows voice typing (Win + H).";
const errors: Record<string, string> = {
  "not-allowed": "Allow microphone access for TaskPilot, then try again.",
  "service-not-allowed": "Your browser blocked speech recognition. " + fallback,
  "audio-capture": "Check that your microphone is connected and available.",
  "no-speech": "No words recognized. Try again closer to the microphone. " + fallback,
  "language-not-supported": "English recognition is unavailable in this browser. " + fallback,
  "start-timeout": "The microphone didn’t start. Check microphone access and try again.",
  incomplete: "The browser didn’t finish transcribing. Please try again.",
  timeout: "Speech recognition timed out. Please try again. " + fallback,
  unsupported: "Voice input is unavailable in this browser. " + fallback,
  network: "The speech service is unavailable. Check your connection or try again. " + fallback,
};
const labels = { starting: "Starting microphone…", listening: "Listening…", finishing: "Finishing…" };

export function VoiceInput({ targetId, onChange, onListeningChange, disabled, field = "booking" }: VoiceProps) {
  const session = useRef<ReturnType<typeof englishDictation> | null>(null);
  const pendingSelection = useRef<{
    target: HTMLTextAreaElement | HTMLInputElement | HTMLSelectElement;
    value: string;
    caret: number;
  } | null>(null);
  const [phase, setPhase] = useState<VoicePhase>();
  const [message, setMessage] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [partial, setPartial] = useState<{ text: string; insert: () => void }>();
  const active = !!phase;

  // Restore the caret after React commits the controlled field and makes it editable.
  useLayoutEffect(() => {
    const pending = pendingSelection.current;
    if (!pending || active) return;
    pendingSelection.current = null;
    const { target } = pending;
    if (!target.isConnected || target.value !== pending.value) return;
    target.focus();
    if (!(target instanceof HTMLSelectElement)) target.setSelectionRange(pending.caret, pending.caret);
  });

  useEffect(() => {
    const target = document.getElementById(targetId);
    const clearFeedback = () => {
      setMessage("");
      setShowSettings(false);
      setPartial(undefined);
    };
    clearFeedback();
    const cancel = () => {
      session.current?.cancel();
      setPartial(undefined);
    };
    const onVisibility = () => { if (document.hidden) cancel(); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (session.current) event.preventDefault();
        cancel();
      }
    };
    window.addEventListener("pagehide", cancel);
    target?.addEventListener("input", clearFeedback);
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pagehide", cancel);
      target?.removeEventListener("input", clearFeedback);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("keydown", onKey);
      cancel();
    };
  }, [disabled, targetId, field]);

  function start() {
    const target = document.getElementById(targetId);
    if (disabled || session.current || !(target instanceof HTMLTextAreaElement ||
        target instanceof HTMLInputElement || target instanceof HTMLSelectElement) || target.disabled) return;
    const original = target.value;
    const replace = target instanceof HTMLSelectElement || field === "format" || field === "ticketCount";
    const startAt = replace ? 0 : target.selectionStart ?? original.length;
    const endAt = replace ? original.length : target.selectionEnd ?? original.length;
    const insert = (text: string) => {
      setPartial(undefined);
      setMessage("");
      if (!target.isConnected || session.current) return;
      const words = spokenText(text, field);
      if (!words) {
        setMessage(field === "format" ? "Try a listed format, such as “two D” or “IMAX three D”." :
          field === "ticketCount" ? "Say a number from one to ten." : errors["no-speech"]);
        return;
      }
      if (target.value !== original) return setMessage("The text changed. Please dictate again.");
      const { value, caret } = insertSpeech(original, startAt, endAt, words);
      if (!(target instanceof HTMLSelectElement) && target.maxLength >= 0 && value.length > target.maxLength) {
        return setMessage("This would exceed the character limit. Try a shorter phrase.");
      }
      pendingSelection.current = { target, value, caret };
      onChange(value);
    };

    setShowSettings(false);
    setPartial(undefined);
    setMessage("");
    setPhase("starting");
    onListeningChange(true);
    session.current = englishDictation((nextPhase, preview) => {
      setPhase(nextPhase);
      setMessage(preview);
    }, (result, preview) => {
      session.current = null;
      setPhase(undefined);
      setMessage("");
      onListeningChange(false);
      if ("cancelled" in result || !target.isConnected) return;
      if ("text" in result) return insert(result.text);
      setShowSettings(["not-allowed", "start-timeout", "audio-capture"].includes(result.error));
      setMessage(errors[result.error] ?? "Voice input stopped. Please try again. " + fallback);
      // Keep an interrupted prompt available for review without inserting an unfinished command.
      if (preview && target instanceof HTMLTextAreaElement && ["network", "timeout", "incomplete"].includes(result.error)) {
        setPartial({ text: preview, insert: () => insert(preview) });
      }
      target.focus();
    });
    session.current.start();
  }

  return <div className="voice-input">
    <div className="voice-controls">
      <button type="button" aria-controls={targetId} aria-pressed={active}
        aria-label={active ? "Stop voice input" : "Start voice input"} aria-describedby={targetId + "-voice"}
        disabled={disabled || phase === "finishing"}
        onClick={() => session.current ? session.current.stop() : start()}>
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          {active ? <rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" /> :
            <><rect x="9" y="2" width="6" height="13" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6" /></>}
        </svg>
        {active ? "Stop" : "Dictate"}
      </button>
      {active && <button type="button" onClick={() => session.current?.cancel()}>Discard</button>}
      <span className="voice-language">English</span>
    </div>
    <div id={targetId + "-voice"} aria-live="polite" aria-atomic="true" className="voice-hint">
      {phase && <strong>{labels[phase]} </strong>}
      {message || (!phase && "Your browser may process speech online.")}
      {partial && <>
        <div>“{partial.text}”</div>
        <button type="button" onClick={partial.insert}>Use partial text</button>
      </>}
      {showSettings && location.protocol === "chrome-extension:" &&
        <button type="button" onClick={() => void chrome.runtime.openOptionsPage()}>Microphone settings</button>}
    </div>
  </div>;
}
