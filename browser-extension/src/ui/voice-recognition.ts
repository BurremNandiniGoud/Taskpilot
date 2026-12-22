// The result types are in lib.dom, but the constructor is still prefixed in some browsers.
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: () => void;
  onspeechend: () => void;
  onresult: (event: { results: SpeechRecognitionResultList }) => void;
  onnomatch: () => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

export type VoicePhase = "starting" | "listening" | "finishing";
type Outcome = { text: string } | { error: string } | { cancelled: true };

export function englishDictation(
  progress: (phase: VoicePhase, preview: string) => void,
  complete: (result: Outcome, preview: string) => void,
) {
  const browser = window as SpeechWindow;
  const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  let current: Recognition | undefined;
  let timeout: number;
  let preview = "";
  let finalText = "";
  let finishing = false;

  function finish(result: Outcome, abort = false) {
    const previous = current;
    current = undefined; // abort() can synchronously fire error and end.
    window.clearTimeout(timeout);
    if (abort) {
      try { previous?.abort(); } catch { /* Already closed. */ }
    }
    complete(result, preview);
  }

  function waitForEnd() {
    if (finishing) return;
    finishing = true;
    progress("finishing", preview);
    window.clearTimeout(timeout);
    // A service can return a final result but fail to signal the end of capture.
    timeout = window.setTimeout(() => finish(finalText ? { text: finalText } : { error: "timeout" }, true), 7000);
  }

  function stop() {
    if (!current || finishing) return;
    waitForEnd();
    try { current.stop(); } catch { finish({ error: "aborted" }, true); }
  }

  function listen(lang: "en-IN" | "en-US") {
    if (!Recognizer) return finish({ error: "unsupported" });
    try {
      const recognition = new Recognizer();
      current = recognition;
      recognition.lang = lang;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.onstart = () => {
        if (current !== recognition || finishing) return;
        window.clearTimeout(timeout);
        timeout = window.setTimeout(stop, 60000);
        progress("listening", "");
      };
      recognition.onspeechend = () => {
        if (current === recognition) waitForEnd();
      };
      recognition.onresult = ({ results }) => {
        if (current !== recognition) return;
        // Every event replaces the previous hypothesis, including revised segments.
        const parts = Array.from(results);
        preview = parts.map(part => part[0]?.transcript.trim()).filter(Boolean).join(" ");
        finalText = parts.every(part => part.isFinal !== false) ? preview : "";
        if (finalText && !finishing) waitForEnd();
        else progress(finishing ? "finishing" : "listening", preview);
      };
      recognition.onnomatch = () => {
        if (current === recognition) finish({ error: "no-speech" }, true);
      };
      recognition.onerror = ({ error }) => {
        if (current !== recognition) return;
        if (error === "language-not-supported" && lang === "en-IN" && !preview && !finishing) {
          window.clearTimeout(timeout);
          listen("en-US");
          return;
        }
        finish({ error });
      };
      recognition.onend = () => {
        if (current !== recognition) return;
        finish(finalText ? { text: finalText } : { error: preview ? "incomplete" : "no-speech" });
      };
      timeout = window.setTimeout(() => finish({ error: "start-timeout" }, true), 15000);
      recognition.start();
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      finish({ error: name === "NotAllowedError" || name === "SecurityError" ? "not-allowed" : "aborted" }, true);
    }
  }

  return {
    start: () => listen("en-IN"),
    stop,
    cancel: () => finish({ cancelled: true }, true),
  };
}
