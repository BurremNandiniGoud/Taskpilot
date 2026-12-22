import { commonCategories, movieFormats, validSeatCategory } from "../shared/booking-preferences";
import { seatPositions } from "../shared/seat-position";
import { Component, useEffect, useState, type ErrorInfo, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_MODELS } from "../shared/defaults";
import type { ExtensionMessage, ExtensionResponse, ExtensionState } from "../shared/messages";
import type { ApiProvider, TaskState } from "../shared/types";
import type { SeatMapScreenshot } from "../shared/agent-contracts";
import "./style.css";
import { Assistant } from "./assistant";
import { VoiceInput } from "./voice-input";

class AppErrorBoundary extends Component<{ children: ReactNode }, { error?: string }> {
  state: { error?: string } = {};

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : "The extension screen encountered an unknown error." };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    console.error("TaskPilot UI failed to render.", error);
  }

  render() {
    if (this.state.error) {
      return (
        <main className="app">
          <div className="error" role="alert">
            TaskPilot could not render this screen: {this.state.error}
            <br />Reload the extension from chrome://extensions and reopen TaskPilot.
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

async function send(message: ExtensionMessage) {
  const response = await chrome.runtime.sendMessage(message) as ExtensionResponse;
  if (!response?.ok) throw new Error(response?.error || "The extension did not respond.");
  return response;
}

function useExtensionState() {
  const [state, setState] = useState<ExtensionState>();
  const [error, setError] = useState("");

  async function refresh() {
    try {
      const response = await send({ type: "GET_STATE" });
      if (response.ok && response.state) setState(response.state);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load extension state.");
    }
  }

  useEffect(() => {
    void refresh();
    const changed = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area === "local" && (changes["taskpilot.currentTask"] || changes["taskpilot.settings"])) {
        void refresh();
      }
    };
    chrome.storage.onChanged.addListener(changed);
    return () => chrome.storage.onChanged.removeListener(changed);
  }, []);

  return { state, error, refresh, setError };
}

function useCommand(refresh: () => Promise<void>, setError: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  async function run(message: ExtensionMessage): Promise<ExtensionResponse | undefined> {
    setBusy(true);
    setError("");
    try {
      const response = await send(message);
      await refresh();
      return response;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The action failed.");
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

function SeatMapPreview({
  screenshot,
  seats,
}: {
  screenshot: SeatMapScreenshot;
  seats: Array<{ label: string; x: number; y: number }>;
}) {
  return (
    <div className="seat-map-preview" style={{ marginTop: 14, overflow: "hidden", border: "1px solid #dfe6f0", borderRadius: 8 }}>
      <div className="seat-map-image" style={{ position: "relative", width: "100%", background: "#edf1f7" }}>
        <img src={screenshot.dataUrl} alt="Current BookMyShow seat-map viewport" style={{ display: "block", width: "100%", height: "auto" }} />
        {seats.map(seat => (
          <span
            className="seat-map-marker"
            key={seat.label}
            style={{
              position: "absolute",
              left: `${seat.x * 100}%`,
              top: `${seat.y * 100}%`,
              transform: "translate(-50%, -50%)",
              padding: "2px 4px",
              border: "1px solid white",
              borderRadius: 5,
              color: "white",
              background: "#26734d",
              boxShadow: "0 1px 5px #0008",
              fontSize: 10,
              fontWeight: 700,
              whiteSpace: "nowrap",
            }}
          >
            {seat.label}
          </span>
        ))}
      </div>
      <dl className="seat-map-metadata" style={{ display: "grid", gridTemplateColumns: "90px minmax(0, 1fr)", gap: "5px 10px", margin: 0, padding: 10, fontSize: 11 }}>
        <dt>Page</dt><dd>{screenshot.url}</dd>
        <dt>Observation</dt><dd>{screenshot.observationId || "unavailable"}</dd>
        <dt>Captured</dt><dd>{screenshot.capturedAt}</dd>
        <dt>Image size</dt><dd>{screenshot.imageWidth} × {screenshot.imageHeight}px</dd>
        <dt>Viewport</dt><dd>
          {screenshot.canvasGeometry.viewport.width} × {screenshot.canvasGeometry.viewport.height}px
          {" · "}DPR {screenshot.canvasGeometry.viewport.devicePixelRatio}
          {" · "}scroll {screenshot.canvasGeometry.viewport.scrollX},{screenshot.canvasGeometry.viewport.scrollY}
        </dd>
        <dt>Canvas layers</dt><dd>{JSON.stringify(screenshot.canvasGeometry.regions)}</dd>
      </dl>
    </div>
  );
}

function TaskView({
  task,
  run,
  busy,
}: {
  task: TaskState;
  run: (message: ExtensionMessage) => Promise<ExtensionResponse | undefined>;
  busy: boolean;
}) {
  const [answer, setAnswer] = useState("");
  const [dictating, setDictating] = useState(false);
  const [shareWithGemini, setShareWithGemini] = useState(
    task.screenshotConsent.granted && task.screenshotConsent.recipient === "gemini",
  );
  const [preview, setSeatMapScreenshot] = useState<SeatMapScreenshot>();
  const proposal = task.seatMapProposal;
  const categoryOptions = task.seatCategoryOptions;
  const timeRange = task.request.timeRange;
  const activity = task.activity.filter(entry => !entry.message.startsWith("Seat setup diagnostic:")).reverse();
  const canAutoSelect = task.screenshotConsent.granted && task.screenshotConsent.recipient === "gemini" &&
    !task.pendingSeatClick && validSeatCategory(task.request.seatCategory);
  const seatMapScreenshot = proposal && preview?.observationId === proposal.observationId &&
    preview.imageFingerprint === proposal.imageFingerprint ? preview : undefined;
  async function previewSeatMap() {
    const response = await run({ type: "ANALYZE_SEAT_MAP", shareWithGemini });
    if (response?.ok) setSeatMapScreenshot(response.seatMapScreenshot);
  }
  useEffect(() => {
    if (task.status !== "WAITING_FOR_SEAT_APPROVAL" || !proposal) {
      setSeatMapScreenshot(undefined);
      return;
    }
    let active = true;
    void send({ type: "GET_SEAT_MAP_PREVIEW" }).then(response => {
      if (active && response.seatMapScreenshot) setSeatMapScreenshot(response.seatMapScreenshot);
    }).catch(() => { /* A sleeping worker can lose the preview. Offer a refresh. */ });
    return () => { active = false; };
  }, [task.status, proposal?.observationId]);
  return (
    <section className="card">
      <div className="task-heading">
        <div>
          <div className="eyebrow">CURRENT TASK</div>
          <h2>{task.request.movie || "Booking request"}</h2>
        </div>
        <span className={`status status-${task.status.toLowerCase()}`}>{task.status.replaceAll("_", " ")}</span>
      </div>
      {task.status !== "WAITING_FOR_REQUIREMENTS" && <p className="step" role="status">{task.pendingSeatClick && task.status === "WAITING_FOR_USER" && !task.seatMapProposal
        ? "The previous attempt at " + task.pendingSeatClick + " is unconfirmed. Recheck the map before starting another selection."
        : task.status === "WAITING_FOR_APPROVAL" ? "Check the details before opening BookMyShow."
        : task.currentStep.split("; crop geometry:")[0]}</p>}
      {["WAITING_FOR_REQUIREMENTS", "WAITING_FOR_APPROVAL"].includes(task.status) &&
        <p className="fine-print">Your request<br />{task.instruction}</p>}
      {task.request.ticketCount && task.bookingTabId !== undefined && <p className="fine-print">
        {task.request.ticketCount} {task.request.ticketCount === 1 ? "ticket" : "tickets"}
        {task.request.format && " · " + task.request.format}
        {validSeatCategory(task.request.seatCategory) && !categoryOptions ? " · " + task.request.seatCategory : " · Choose a price category"}
        {task.request.seatPosition && " · " + task.request.seatPosition}
        {timeRange && <><br />Showtime {timeRange.start}–{timeRange.end}
          {task.selectedShowtime && " · Selected " + task.selectedShowtime}</>}
      </p>}
      <p className="fine-print">
        Screenshot sharing for this task: {task.screenshotConsent.granted
          ? `consented for ${task.screenshotConsent.recipient === "openai" ? "OpenAI" : "Google Gemini"}`
          : "off"}.
      </p>
      {task.status === "WAITING_FOR_REQUIREMENTS" && (
        <form onSubmit={event => {
          event.preventDefault();
          if (dictating) return;
          void run({ type: "ANSWER_REQUIREMENT", answer }).then(saved => {
            if (saved) setAnswer("");
          });
        }}>
          <label htmlFor="requirement-answer">{task.pendingQuestion}</label>
          {task.pendingField === "seatCategory" && <>
            <div className="seat-choices">
              {(categoryOptions ?? commonCategories.map(name => ({ name, price: undefined }))).map(({name, price}) =>
                <button type="button" key={name} disabled={dictating || busy}
                  aria-pressed={answer === name} onClick={() => setAnswer(name)}>
                  {name}{price !== undefined && " · ₹" + price}
                </button>)}
            </div>
            {categoryOptions && <p className="fine-print">Prices are per ticket before fees. Choose a category and submit to continue with this show.</p>}
          </>}
          {task.pendingField === "seatPosition" && <>
            <div className="seat-choices">{seatPositions.map(position=>
              <button key={position} type="button" disabled={dictating} aria-pressed={answer===position}
                onClick={()=>setAnswer(position)}>{position}</button>)}</div>
            <p className="fine-print">Front and back require a visible screen marker. For a specific row or seat numbers, type your choice below.</p>
          </>}
          {task.pendingField === "format" ? (
            <select id="requirement-answer" value={answer} disabled={dictating} onChange={event => setAnswer(event.target.value)} required>
              <option value="">Choose a format</option>
              {movieFormats.map(format => <option key={format}>{format}</option>)}
            </select>
          ) : (
            <input id="requirement-answer" value={answer} readOnly={dictating} maxLength={500} onChange={event => setAnswer(event.target.value)}
              placeholder={task.pendingField === "seatPosition" ? "Row G or G5, G6" :
                task.pendingField === "language" ? "e.g. Telugu" : undefined} autoComplete="off" />
          )}
          <VoiceInput targetId="requirement-answer" field={task.pendingField} onChange={setAnswer}
            disabled={busy} onListeningChange={setDictating} />
          <button disabled={dictating || busy || !answer.trim()}>Submit answer</button>
        </form>
      )}
      {task.status === "WAITING_FOR_APPROVAL" && (
        <>
          <pre className="summary">{Object.entries(task.request)
            .filter(([, value]) => value !== null)
            .map(([key, value]) => `${key.replace(/[A-Z]/g, c => " " + c.toLowerCase())}: ${typeof value === "object" ? `${value.start}-${value.end}` : value}`)
            .join("\n")}</pre>
          {timeRange && timeRange.start >= "18:00" && timeRange.end === "23:59" &&
            <p className="fine-print">I’ll look for shows from {timeRange.start} until midnight on the selected date.</p>}
          {canAutoSelect && <>
            <p className="fine-print">Auto-select lets TaskPilot click verified matching seats for this booking. It stops before checkout. The standard option lets you review the seat map first.</p>
            <button className="primary" disabled={busy}
              onClick={() => run({ type: "APPROVE_TASK", autoSelectForTask: task.id })}>
              Approve and auto-select seats
            </button>
          </>}
          <button className={canAutoSelect ? "secondary" : "primary"} disabled={busy} onClick={() => run({ type: "APPROVE_TASK" })}>
            Approve and start browser
          </button>
        </>
      )}
      {["WAITING_FOR_SEAT_ANALYSIS", "WAITING_FOR_SEAT_APPROVAL"].includes(task.status) && (
        <div className="notice">
          <strong>Scroll down in BookMyShow</strong> to check lower rows. Keep the {task.request.seatCategory} heading,
          row letters and seat numbers visible together.
          {task.seatMapViews ? " Send another screenshot to Gemini to search the new view. This replaces the previous preview." :
            " Gemini can only check the visible part of the map."}
        </div>
      )}
      {task.status === "WAITING_FOR_SEAT_ANALYSIS" && (
        <div className="seat-map-consent">
          <p>Find {task.request.ticketCount} adjacent {task.request.seatCategory} seats. Your preference is {task.request.seatPosition || "Best available"}.</p>
          <label className="consent-option">
            <input
              type="checkbox"
              checked={shareWithGemini}
              onChange={event => setShareWithGemini(event.target.checked)}
            />
            <span>
              I agree to send the visible BookMyShow screenshot and booking details to Google Gemini
              for this task’s seat-map analysis. This consent is task-specific and off by default.
            </span>
          </label>
          <p className="fine-print">Select the best verified match now, or review a preview first. TaskPilot stops before checkout.</p>
          <button
            className="primary"
            disabled={busy || !shareWithGemini}
            onClick={() => run({type:"SELECT_BEST_SEATS", taskId:task.id, shareWithGemini:true})}
          >
            Select best available seats
          </button>
          <button className="secondary" disabled={busy || !shareWithGemini} onClick={previewSeatMap}>
            {task.seatMapViews ? "Send new screenshot to Gemini" : "Preview seats first"}
          </button>
        </div>
      )}
      {task.status === "WAITING_FOR_SEAT_APPROVAL" && task.seatMapProposal && (
        <>
          <button className="secondary" disabled={busy || !shareWithGemini} onClick={previewSeatMap}>
            Send new screenshot to Gemini
          </button>
          <p>For <strong>{task.request.seatPosition || "Best available"}</strong>, review {task.seatMapProposal.seats.map(seat => seat.label).join(", ")}.</p>
          {seatMapScreenshot && <SeatMapPreview screenshot={seatMapScreenshot} seats={task.seatMapProposal.seats} />}
          {!seatMapScreenshot && (
            <p className="fine-print">
              The screenshot preview is no longer in memory. Refresh and re-analyze before approving any clicks.
            </p>
          )}
          <button
            className="primary"
            disabled={busy || !seatMapScreenshot}
            onClick={() => run({
              type: "APPROVE_SEAT_MAP_PLAN",
              observationId: task.seatMapProposal!.observationId,
              imageFingerprint: task.seatMapProposal!.imageFingerprint,
            })}
          >
            Approve these seats and verify each click
          </button>
        </>
      )}
      {task.status === "WAITING_FOR_DECISION" && task.decisionOptions?.map(option => (
        <button className="option" key={option.id} disabled={busy}
          onClick={() => run({ type: "CHOOSE_OPTION", optionId: option.id })}>
          <strong>{option.label}</strong><span>{option.details}</span>
        </button>
      ))}
      {["WAITING_FOR_USER", "LOGIN_HANDOFF", "BLOCKED"].includes(task.status) && <>
        {canAutoSelect && <button className="primary" disabled={busy}
          onClick={() => run({ type: "CONTINUE_TASK", autoSelectForTask: task.id })}>
          Continue and auto-select seats
        </button>}
        <button className={canAutoSelect ? "secondary" : "primary"} disabled={busy} onClick={() => run({ type: "CONTINUE_TASK" })}>
          {task.pendingSeatClick ? "Recheck selected seats" :
            task.request.seatCategory && !validSeatCategory(task.request.seatCategory)
              ? "Correct seat category and continue" : "Continue after checking the browser"}
        </button>
      </>}
      {task.bookingTabId !== undefined && !["CANCELLED", "FAILED"].includes(task.status) && (
        <button className="secondary" disabled={busy} onClick={() => run({ type: "FOCUS_TAB" })}>
          Show BookMyShow tab
        </button>
      )}
      {!["CANCELLED", "FAILED", "PAYMENT_HANDOFF"].includes(task.status) && (
        <button className="text-button danger" disabled={busy && task.status !== "PARSING"} onClick={() => run({ type: "CANCEL_TASK" })}>
          Cancel task
        </button>
      )}
      <details className="activity" open>
        <summary>Live activity ({activity.length})</summary>
        <ol>{activity.map((entry, index) => (
          <li key={`${entry.at}-${index}`}><time>{new Date(entry.at).toLocaleTimeString()}</time>{entry.message}</li>
        ))}</ol>
      </details>
    </section>
  );
}

function TaskApp({ compact = false }: { compact?: boolean }) {
  const { state, error, refresh, setError } = useExtensionState();
  const { busy, run } = useCommand(refresh, setError);
  const [instruction, setInstruction] = useState("");
  const [dictating, setDictating] = useState(false);
  const [screenshotConsent, setScreenshotConsent] = useState(false);
  const [dumpingSnapshot, setDumpingSnapshot] = useState(false);
  const [seatMapDiagnostic, setSeatMapDiagnostic] = useState<SeatMapScreenshot>();
  const active = state?.task && !["CANCELLED", "FAILED", "PAYMENT_HANDOFF"].includes(state.task.status);
  const savedInstruction = state?.task?.status === "FAILED" && state.task.bookingTabId === undefined &&
    !state.task.request.movie ? state.task.instruction : "";
  useEffect(() => {
    if (savedInstruction) setInstruction(draft => draft || savedInstruction);
  }, [savedInstruction]);

  async function dumpPageSnapshot() {
    setDumpingSnapshot(true);
    setError("");
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id === undefined) throw new Error("Could not find the active browser tab.");
      const result = await chrome.tabs.sendMessage(tab.id, { type: "TASKPILOT_DUMP_PAGE" });
      if (!result?.ok || !result.snapshot || !result.region ||
          typeof result.region.html !== "string") {
        throw new Error(result?.error || "The content script returned an invalid snapshot fixture.");
      }

      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const downloads = [
        {
          name: `taskpilot-snapshot-${timestamp}.json`,
          type: "application/json",
          contents: JSON.stringify({
            capturedAt: result.capturedAt,
            snapshot: result.snapshot,
            region: { scope: result.region.scope, file: `taskpilot-region-${timestamp}.html` },
          }, null, 2),
        },
        {
          name: `taskpilot-region-${timestamp}.html`,
          type: "text/html",
          contents: `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>Sanitized page region</title>${result.region.html}`,
        },
      ];
      for (const download of downloads) {
        const url = URL.createObjectURL(new Blob([download.contents], { type: download.type }));
        const link = document.createElement("a");
        link.href = url;
        link.download = download.name;
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not export the page snapshot.");
    } finally {
      setDumpingSnapshot(false);
    }
  }

  return (
    <>
      {error && <div className="error" role="alert">{error}</div>}
      {!compact && import.meta.env.MODE === "development" && (
        <section className="card">
          <div className="eyebrow">DEVELOPER DIAGNOSTICS</div>
          <p>Capture the active task’s seat-map viewport and matching canvas geometry. This local diagnostic is not uploaded.</p>
          <button
            className="secondary"
            disabled={busy}
            onClick={async () => {
              const response = await run({ type: "CAPTURE_SEAT_MAP_DIAGNOSTICS" });
              if (response?.ok && response.seatMapScreenshot) {
                setSeatMapDiagnostic(response.seatMapScreenshot);
              }
            }}
          >
            Capture seat-map diagnostic
          </button>
          {seatMapDiagnostic && <SeatMapPreview screenshot={seatMapDiagnostic} seats={[]} />}
          <p>Export the current seat-map inspection and a sanitized page-region HTML fixture.</p>
          <button className="secondary" disabled={dumpingSnapshot} onClick={() => void dumpPageSnapshot()}>
            {dumpingSnapshot ? "Exporting snapshot…" : "Dump page snapshot"}
          </button>
        </section>
      )}
      {!state ? <p className="muted">Loading TaskPilot…</p> : (
        <>
          {!state.settings.apiKeysConfigured[state.settings.provider] && (
            <div className="notice">
              TaskPilot can read booking details locally. Add a Gemini key in Settings for visual seat maps.
            </div>
          )}
          {state.task && state.task.status !== "CANCELLED" &&
            <TaskView key={state.task.id} task={state.task} run={run} busy={busy} />}
          {!active && (
            <section className="card">
              {savedInstruction && <p className="fine-print">You can edit the saved request and prepare it again.</p>}
              <label htmlFor="instruction">What would you like to find?</label>
              <textarea id="instruction" rows={compact ? 3 : 5} maxLength={2000}
                placeholder="Example: Find two tickets for a movie in Hyderabad tomorrow evening."
                value={instruction} readOnly={dictating} onChange={event => setInstruction(event.target.value)} />
              <VoiceInput targetId="instruction" field="booking" onChange={setInstruction} disabled={busy} onListeningChange={setDictating} />
              {state.settings.apiKeysConfigured[state.settings.provider] && <label className="consent-option">
                <input type="checkbox" checked={screenshotConsent} onChange={event => setScreenshotConsent(event.target.checked)} />
                <span>
                  Allow relevant browser screenshots to be shared with {state.settings.provider === "gemini" ? "Google Gemini" : "OpenAI"} for this task.
                  With Gemini, TaskPilot can find your preferred seats on visual maps. You can review the seats first or authorize automatic selection when you approve the booking request.
                </span>
              </label>}
              <button className="primary" disabled={dictating || busy || !instruction.trim()}
                onClick={async () => {
                  if (await run({ type: "START_TASK", instruction, screenshotConsent })) {
                    setInstruction("");
                    setScreenshotConsent(false);
                  }
                }}>
                Prepare request
              </button>
              <p className="fine-print">TaskPilot asks for your approval before opening BookMyShow. It stops before payment.</p>
            </section>
          )}
          {state.task?.status === "CANCELLED" && <details className="activity">
            <summary>Last cancelled booking</summary>
            <TaskView key={state.task.id} task={state.task} run={run} busy={busy} />
          </details>}
          {state.settings.apiKeysConfigured[state.settings.provider] && (
            <p className="fine-print">
              {state.settings.provider === "gemini" ? "Gemini" : "OpenAI"} key configured · {state.settings.model}
            </p>
          )}
        </>
      )}
    </>
  );
}

function MicrophoneSettings() {
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");

  async function checkMicrophone() {
    setChecking(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      setMessage("Microphone access granted. Return to your prompt and select Dictate.");
    } catch {
      setMessage("Check microphone access in browser and system settings. On Windows, you can also use Win + H in a text field.");
    } finally {
      setChecking(false);
    }
  }

  return <section className="card">
    <h2>Voice input</h2>
    <p className="fine-print">Allow access here if Dictate cannot open the microphone. This check releases it immediately.</p>
    <button type="button" className="secondary" disabled={checking} onClick={checkMicrophone}>
      {checking ? "Checking…" : "Allow microphone access"}
    </button>
    <p className="fine-print" aria-live="polite">{message}</p>
  </section>;
}

function SettingsApp() {
  const { state, error, refresh, setError } = useExtensionState();
  const { busy, run } = useCommand(refresh, setError);
  const [apiKey, setApiKey] = useState("");
  const [provider, setProvider] = useState<ApiProvider>("gemini");
  const [model, setModel] = useState(DEFAULT_MODELS.gemini);
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [startTime, setStartTime] = useState("17:00");
  const [endTime, setEndTime] = useState("22:00");
  const [seatCategory, setSeatCategory] = useState("Gold");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!state) return;
    setProvider(state.settings.provider);
    setModel(state.settings.model);
    setTimezone(state.settings.defaults.timezone);
    setStartTime(state.settings.defaults.preferredTimeRange.start);
    setEndTime(state.settings.defaults.preferredTimeRange.end);
    setSeatCategory(state.settings.defaults.defaultSeatCategory);
  }, [state]);

  function settingsMessage(): Extract<ExtensionMessage, { type: "SAVE_SETTINGS" }> | undefined {
    if (!state) return undefined;
    return {
      type: "SAVE_SETTINGS",
      provider,
      apiKey,
      model,
      defaults: {
        ...state.settings.defaults,
        timezone,
        preferredTimeRange: { start: startTime, end: endTime },
        defaultSeatCategory: seatCategory,
      },
    };
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setMessage("");
    const message = settingsMessage();
    if (!message) return;
    const saved = await run(message);
    if (saved) {
      setApiKey("");
      setMessage("Settings saved. Provider keys are stored separately in Chrome.");
    }
  }

  async function testConnection() {
    setMessage("");
    const message = settingsMessage();
    if (!message) return;
    if (!await run(message)) return;
    setApiKey("");
    try {
      await send({ type: "TEST_PROVIDER" });
      setMessage(`${provider === "gemini" ? "Gemini" : "OpenAI"} connection succeeded.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "API connection failed.");
    }
  }

  return (
    <main className="app settings-app">
      <header className="header">
        <div><span className="brand-mark">T</span><div><h1>TaskPilot Settings</h1><p>Private extension configuration</p></div></div>
      </header>
      {error && <div className="error" role="alert">{error}</div>}
      {message && <div className="notice" role="status">{message}</div>}
      <MicrophoneSettings />
      {!state ? <p className="muted">Loading settings…</p> : (
        <form className="card settings-form" onSubmit={save}>
          <h2>AI provider</h2>
          <label htmlFor="provider">Provider</label>
          <select id="provider" value={provider} onChange={event => {
            const nextProvider = event.target.value as ApiProvider;
            setProvider(nextProvider);
            setApiKey("");
            setModel(DEFAULT_MODELS[nextProvider]);
          }}>
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI</option>
          </select>
          <label htmlFor="api-key">
            {provider === "gemini" ? "Gemini API key" : "OpenAI API key"}
            <span className="muted">
              {state.settings.apiKeysConfigured[provider] ? " Key saved; leave blank to keep it." : " No key saved for this provider."}
            </span>
          </label>
          <input id="api-key" type="password" autoComplete="new-password" value={apiKey}
            onChange={event => setApiKey(event.target.value)}
            placeholder={provider === "gemini" ? "Paste your Google AI Studio key" : "Paste your OpenAI key"} />
          <label htmlFor="model">Model</label>
          <input id="model" value={model} onChange={event => setModel(event.target.value)} maxLength={100} required />
          <div className="button-row">
            <button type="submit" className="primary" disabled={busy}>Save settings</button>
            <button type="button" className="secondary" disabled={busy}
              onClick={() => void testConnection()}>Test connection</button>
          </div>
          <p className="fine-print">Provider keys are stored separately in Chrome extension storage and used only by the service worker.</p>
          <hr />
          <h2>Booking defaults</h2>
          <label htmlFor="timezone">Timezone</label>
          <input id="timezone" value={timezone} onChange={event => setTimezone(event.target.value)} required />
          <div className="field-row">
            <div><label htmlFor="start-time">Preferred start</label><input id="start-time" type="time" value={startTime} onChange={event => setStartTime(event.target.value)} required /></div>
            <div><label htmlFor="end-time">Preferred end</label><input id="end-time" type="time" value={endTime} onChange={event => setEndTime(event.target.value)} required /></div>
          </div>
          <label htmlFor="seat-category">Default seat category</label>
          <input id="seat-category" value={seatCategory} onChange={event => setSeatCategory(event.target.value)} maxLength={40} required />
          <p className="fine-print">TaskPilot never enters passwords, OTPs, payment details, or confirms a purchase.</p>
        </form>
      )}
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing UI root element.");
const compact = location.pathname.endsWith("popup.html");
createRoot(root).render(
  <AppErrorBoundary>
    {location.pathname.endsWith("options.html")
      ? <SettingsApp />
      : <Assistant compact={compact} booking={<TaskApp compact={compact} />} />}
  </AppErrorBoundary>,
);
