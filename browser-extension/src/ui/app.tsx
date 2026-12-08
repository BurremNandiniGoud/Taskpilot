import { Component, useEffect, useState, type ErrorInfo, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_MODELS } from "../shared/defaults";
import type { ExtensionMessage, ExtensionResponse, ExtensionState } from "../shared/messages";
import type { ApiProvider, TaskState } from "../shared/types";
import "./style.css";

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
  async function run(message: ExtensionMessage) {
    setBusy(true);
    setError("");
    try {
      await send(message);
      await refresh();
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The action failed.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

function TaskView({ task, run, busy }: { task: TaskState; run: (message: ExtensionMessage) => Promise<boolean>; busy: boolean }) {
  const [answer, setAnswer] = useState("");
  return (
    <section className="card">
      <div className="task-heading">
        <div>
          <div className="eyebrow">CURRENT TASK</div>
          <h2>{task.request.movie || "Booking request"}</h2>
        </div>
        <span className={`status status-${task.status.toLowerCase()}`}>{task.status.replaceAll("_", " ")}</span>
      </div>
      <p className="step">{task.currentStep}</p>
      {task.status === "WAITING_FOR_REQUIREMENTS" && (
        <form onSubmit={event => {
          event.preventDefault();
          void run({ type: "ANSWER_REQUIREMENT", answer }).then(saved => {
            if (saved) setAnswer("");
          });
        }}>
          <label htmlFor="requirement-answer">{task.pendingQuestion}</label>
          <input id="requirement-answer" value={answer} onChange={event => setAnswer(event.target.value)} autoComplete="off" />
          <button disabled={busy || !answer.trim()}>Submit answer</button>
        </form>
      )}
      {task.status === "WAITING_FOR_APPROVAL" && (
        <>
          <pre className="summary">{Object.entries(task.request)
            .filter(([, value]) => value !== null)
            .map(([key, value]) => `${key}: ${typeof value === "object" ? `${value.start}-${value.end}` : value}`)
            .join("\n")}</pre>
          <button className="primary" disabled={busy} onClick={() => run({ type: "APPROVE_TASK" })}>
            Approve and start browser
          </button>
        </>
      )}
      {task.status === "WAITING_FOR_DECISION" && task.decisionOptions?.map(option => (
        <button className="option" key={option.id} disabled={busy}
          onClick={() => run({ type: "CHOOSE_OPTION", optionId: option.id })}>
          <strong>{option.label}</strong><span>{option.details}</span>
        </button>
      ))}
      {["WAITING_FOR_USER", "LOGIN_HANDOFF", "BLOCKED"].includes(task.status) && (
        <button className="primary" disabled={busy} onClick={() => run({ type: "CONTINUE_TASK" })}>
          Continue after checking the browser
        </button>
      )}
      {task.bookingTabId !== undefined && !["CANCELLED", "FAILED"].includes(task.status) && (
        <button className="secondary" disabled={busy} onClick={() => run({ type: "FOCUS_TAB" })}>
          Show BookMyShow tab
        </button>
      )}
      {!["CANCELLED", "PAYMENT_HANDOFF"].includes(task.status) && (
        <button className="text-button danger" disabled={busy} onClick={() => run({ type: "CANCEL_TASK" })}>
          Cancel task
        </button>
      )}
      <details className="activity" open>
        <summary>Live activity ({task.activity.length})</summary>
        <ol>{[...task.activity].reverse().map((entry, index) => (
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
  const active = state?.task && !["CANCELLED", "FAILED", "PAYMENT_HANDOFF"].includes(state.task.status);

  async function openSidePanel() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.windowId === undefined) throw new Error("Could not find the current Chrome window.");
      await chrome.sidePanel.open({ windowId: tab.windowId });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not open the TaskPilot side panel.");
    }
  }

  return (
    <main className={compact ? "app compact" : "app"}>
      <header className="header">
        <div><span className="brand-mark">T</span><div><h1>TaskPilot</h1><p>Visible, user-approved booking assistance</p></div></div>
        <div className="button-row">
          {compact && <button className="icon-button" onClick={() => void openSidePanel()}>Live panel</button>}
          <button className="icon-button" title="Open settings" onClick={() => void chrome.runtime.openOptionsPage()}>Settings</button>
        </div>
      </header>
      {error && <div className="error" role="alert">{error}</div>}
      {!state ? <p className="muted">Loading TaskPilot…</p> : (
        <>
          {!state.settings.apiKeysConfigured[state.settings.provider] && (
            <div className="notice">
              Add a {state.settings.provider === "gemini" ? "Gemini" : "OpenAI"} API key in Settings before starting a task.
            </div>
          )}
          {state.task && <TaskView task={state.task} run={run} busy={busy} />}
          {!active && (
            <section className="card">
              <label htmlFor="instruction">What would you like to find?</label>
              <textarea id="instruction" rows={compact ? 3 : 5} maxLength={2000}
                placeholder="Example: Find two tickets for a movie in Hyderabad tomorrow evening."
                value={instruction} onChange={event => setInstruction(event.target.value)} />
              <button className="primary" disabled={busy || !instruction.trim() || !state.settings.apiKeysConfigured[state.settings.provider]}
                onClick={async () => {
                  if (await run({ type: "START_TASK", instruction })) setInstruction("");
                }}>
                Prepare request
              </button>
              <p className="fine-print">TaskPilot asks for your approval before opening BookMyShow. It stops before payment.</p>
            </section>
          )}
          {state.settings.apiKeysConfigured[state.settings.provider] && (
            <p className="fine-print">
              {state.settings.provider === "gemini" ? "Gemini" : "OpenAI"} key configured · {state.settings.model}
            </p>
          )}
        </>
      )}
    </main>
  );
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
createRoot(root).render(
  <AppErrorBoundary>
    {location.pathname.endsWith("options.html")
      ? <SettingsApp />
      : <TaskApp compact={location.pathname.endsWith("popup.html")} />}
  </AppErrorBoundary>,
);
