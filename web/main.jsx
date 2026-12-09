import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import "./style.css";

const socket = io("http://127.0.0.1:3001");

function statusLabel(status) {
  const labels = {
    WAITING_FOR_REQUIREMENTS: "Waiting for details",
    WAITING_FOR_USER: "Waiting for manual action",
    WAITING_FOR_APPROVAL: "Waiting for approval",
    BOOKING_SUMMARY: "Review booking details",
    OPENING_BOOKMYSHOW: "Opening website",
    MOVIE_DISCOVERY: "Searching for shows",
    CINEMA_DISCOVERY: "Searching for cinemas",
    SHOW_SELECTION: "Selecting a show",
    LOGIN_HANDOFF: "Waiting for login / OTP",
    SEAT_SELECTION: "Selecting seats",
    SEAT_VERIFICATION: "Verifying seats",
    PRICE_VERIFICATION: "Checking total",
    PAYMENT_HANDOFF: "Ready for payment handoff",
    WAITING_FOR_HANDOFF: "Ready for manual handoff",
    BLOCKED: "Blocked by website",
    CANCELLED: "Cancelled",
    FAILED: "Failed",
  };
  return labels[status] || status?.replaceAll("_", " ").toLower || "Ready";
}

function App() {
  const [{ task, events, browserMode, bookingDefaults }, setState] = useState({ events: [], browserMode: "chrome-extension" });
  const [text, setText] = useState("");
  const [browserTab, setBrowserTab] = useState(null);
  const [browserError, setBrowserError] = useState("");
  const [socketConnected, setSocketConnected] = useState(socket.connected);
  const [actionError, setActionError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState(null);
  const [settingsError, setSettingsError] = useState("");
  useEffect(() => {
    let lastReconnectKey = "";
    const reconnectBrowserTab = () => {
      const params = new URLSearchParams(location.search);
      const queryExtensionId = params.get("extensionId");
      const queryTabId = params.get("tabId");
      const extensionId = queryExtensionId || sessionStorage.getItem("taskpilot-extension-id");
      const tabIdValue = queryTabId || sessionStorage.getItem("taskpilot-bms-tab-id");
      const tabId = Number(tabIdValue);
      if (queryExtensionId && queryTabId && Number.isSafeInteger(tabId) && tabId >= 0) {
        sessionStorage.setItem("taskpilot-extension-id", queryExtensionId);
        sessionStorage.setItem("taskpilot-bms-tab-id", String(tabId));
      }
      if (!extensionId || !tabIdValue || !Number.isSafeInteger(tabId) || tabId < 0 ||
          !window.chrome?.runtime?.sendMessage) return;
      const reconnectKey = `${extensionId}:${tabId}`;
      if (lastReconnectKey === reconnectKey) return;
      lastReconnectKey = reconnectKey;
      window.chrome.runtime.sendMessage(extensionId, { type: "OBSERVE_TAB", tabId }, result => {
        const runtimeError = window.chrome?.runtime?.lastError;
        if (runtimeError || result?.error) {
          lastReconnectKey = "";
          setBrowserTab(null);
          setBrowserError(result?.error || runtimeError?.message || "Could not reconnect to the saved BookMyShow tab.");
          return;
        }
        setBrowserError("");
        setBrowserTab({ url: result.url, title: result.title });
        socket.emit("connect-browser-tab", tabId);
      });
    };
    const onSettingsSaved = defaults => {
      setState(current => ({ ...current, bookingDefaults: defaults }));
      setSettingsDraft(defaults);
      setSettingsError("");
    };
    const onSettingsError = message => setSettingsError(message);
    const onSocketConnect = () => {
      setSocketConnected(true);
      setActionError("");
      reconnectBrowserTab();
    };
    const onSocketDisconnect = () => {
      setSocketConnected(false);
      setActionError("TaskPilot lost its server connection. Actions will work again after reconnecting.");
      lastReconnectKey = "";
    };
    const onTaskPilotError = message => setActionError(message);
    socket.on("state", setState);
    socket.on("settings-saved", onSettingsSaved);
    socket.on("settings-error", onSettingsError);
    socket.on("connect", onSocketConnect);
    socket.on("disconnect", onSocketDisconnect);
    socket.on("taskpilot-error", onTaskPilotError);
    reconnectBrowserTab();
    const forwardExtensionCommand = command => {
      const currentExtensionId = sessionStorage.getItem("taskpilot-extension-id");
      const currentTabId = Number(sessionStorage.getItem("taskpilot-bms-tab-id"));
      if (!currentExtensionId || !Number.isInteger(currentTabId)) {
        socket.emit("extension-result", { requestId: command.requestId, error: "Connect a BookMyShow tab first." });
        return;
      }
      if (!window.chrome?.runtime?.sendMessage) {
        socket.emit("extension-result", { requestId: command.requestId, error: "The TaskPilot browser extension is unavailable in this tab." });
        return;
      }
      window.chrome.runtime.sendMessage(currentExtensionId, {
        type: command.kind === "observe" ? "OBSERVE_TAB" : command.kind === "activate" ? "ACTIVATE_TAB" : "ACT_TAB",
        tabId: currentTabId,
        action: command.action,
      }, result => {
        const runtimeError = window.chrome?.runtime?.lastError;
        if (runtimeError || result?.error) {
          socket.emit("extension-result", { requestId: command.requestId, error: result?.error || runtimeError.message });
          return;
        }
        socket.emit("extension-result", { requestId: command.requestId, value: result });
      });
    };
    const onBrowserConnected = result => {
      if (result?.error) {
        setBrowserTab(null);
        setBrowserError(result.error);
      } else {
        setBrowserError("");
        setBrowserTab({ url: result.url, title: result.title });
      }
    };
    socket.on("extension-command", forwardExtensionCommand);
    socket.on("browser-connected", onBrowserConnected);
    return () => {
      socket.off("state", setState);
      socket.off("settings-saved", onSettingsSaved);
      socket.off("settings-error", onSettingsError);
      socket.off("connect", onSocketConnect);
      socket.off("disconnect", onSocketDisconnect);
      socket.off("taskpilot-error", onTaskPilotError);
      socket.off("extension-command", forwardExtensionCommand);
      socket.off("browser-connected", onBrowserConnected);
    };
  }, []);
  const status = task?.status;
  const busy = task?.resumeAvailable === true || ["REQUIREMENTS_COLLECTION", "WAITING_FOR_REQUIREMENTS", "WAITING_FOR_USER", "BOOKING_SUMMARY", "WAITING_FOR_APPROVAL", "OPENING_BOOKMYSHOW", "MOVIE_DISCOVERY", "CINEMA_DISCOVERY", "SHOW_SELECTION", "LOGIN_HANDOFF", "SEAT_SELECTION", "SEAT_VERIFICATION", "PRICE_VERIFICATION", "FINAL_SUMMARY", "PAYMENT_HANDOFF", "WAITING_FOR_HANDOFF", "BLOCKED", "RUNNING"].includes(status);
  const send = (name, value) => {
    if (!socket.connected) {
      setActionError("TaskPilot is disconnected. Wait for the server connection before trying again.");
      return false;
    }
    setActionError("");
    socket.emit(name, value);
    return true;
  };
  const submit = name => { if (send(name, text)) setText(""); };
  const switchToBookMyShow = () => {
    const extensionId = sessionStorage.getItem("taskpilot-extension-id");
    const tabId = Number(sessionStorage.getItem("taskpilot-bms-tab-id"));
    if (!extensionId || !Number.isInteger(tabId)) return setBrowserError("Connect a BookMyShow tab using the extension first.");
    window.chrome?.runtime?.sendMessage(extensionId, { type: "ACTIVATE_TAB", tabId }, result => {
      const runtimeError = window.chrome?.runtime?.lastError;
      if (runtimeError || result?.error) setBrowserError(result?.error || runtimeError.message);
    });
  };
  const requirements = task?.context;
  const openSettings = () => {
    setSettingsDraft(bookingDefaults);
    setSettingsError("");
    setSettingsOpen(value => !value);
  };
  const updateSetting = (key, value) => setSettingsDraft(current => ({ ...current, [key]: value }));
  const updatePreferredTime = (key, value) => setSettingsDraft(current => ({
    ...current,
    preferredTimeRange: { ...current.preferredTimeRange, [key]: value },
  }));
  const updateEveningTime = (key, value) => setSettingsDraft(current => ({
    ...current,
    timeOfDayRanges: {
      ...current.timeOfDayRanges,
      evening: { ...current.timeOfDayRanges.evening, [key]: value },
    },
  }));
  return <main>
    <header>
      <h1>TaskPilot</h1><p>Personal booking assistant with a payment boundary</p>
      <button onClick={openSettings}>{settingsOpen ? "Close settings" : "Settings"}</button>
    </header>
    {task && <section className="card live-panel" role="status" aria-live="polite">
      <div className="live-heading"><h2>Live activity</h2><span className="badge">{statusLabel(status)}</span></div>
      <p>{events.at(-1)?.message || "Task created. Waiting for the next step."}</p>
      {browserMode === "chrome-extension"
        ? browserTab
          ? <p>Live Chrome tab: <b>{browserTab.title}</b> <button onClick={switchToBookMyShow}>Show this tab in Chrome</button></p>
          : <p>Chrome tab is not connected yet. Connect the BookMyShow tab with the TaskPilot extension to watch actions live.</p>
        : <p>TaskPilot is using its separate visible Playwright browser.</p>}
      {status === "FAILED" && task.retryable && <p>No browser action was taken for the failed step. You can retry Gemini from this page.</p>}
    </section>}
    {status === "WAITING_FOR_APPROVAL" && <section className="card approval">
      <h2>Review before browser actions</h2>
      <p>{task.question}</p>
      <p>No browser navigation has started. TaskPilot will ask again when a decision needs your input and will stop before payment.</p>
      <button className="primary" disabled={!socketConnected || (browserMode !== "playwright" && !browserTab)} onClick={() => send("approve", "yes")}>
        {browserMode !== "playwright" && !browserTab ? "Connect Chrome tab to continue" : "Approve and continue"}
      </button>
      <button onClick={() => send("cancel")}>Cancel</button>
    </section>}
    {["WAITING_FOR_REQUIREMENTS", "WAITING_FOR_USER"].includes(status) && <section className="card user-prompt">
      {task.pendingShowCandidates && <h2>Choose how to continue</h2>}
      <label htmlFor="a">{task.question}</label>
      {task.options?.map(o => {
        const candidate = task.pendingShowCandidates?.find(show => String(show.id) === o);
        const label = candidate
          ? `${candidate.cinema} - ${candidate.showtime} - ₹${candidate.price}/ticket${candidate.distanceKm === undefined ? "" : ` - ${candidate.distanceKm} km`}`
          : o;
        return <button key={o} onClick={() => send("answer", o)}>{label}</button>;
      })}
      {!task.pendingShowCandidates && <>
        <input id="a" value={text} onChange={e => setText(e.target.value)} />
        <button className="primary" onClick={() => submit("answer")}>Continue</button>
      </>}
      {status === "WAITING_FOR_USER" && !task.pendingShowCandidates && <button onClick={() => send("continue")}>I've finished this step, continue</button>}
    </section>}
    {actionError && <p role="alert" className="card">{actionError}</p>}
    {task && <section className="status card">
      <span className="badge">{statusLabel(status)}</span>
      <p><b>Request:</b> {task.prompt}</p>
    </section>}
    {settingsOpen && settingsDraft && <section className="card">
      <h2>Booking defaults</h2>
      <label>Timezone <input value={settingsDraft.timezone} onChange={e => updateSetting("timezone", e.target.value)} /></label>
      <label>Default seat category <input value={settingsDraft.defaultSeatCategory} onChange={e => updateSetting("defaultSeatCategory", e.target.value)} /></label>
      <label>Preferred time start <input type="time" value={settingsDraft.preferredTimeRange.start} onChange={e => updatePreferredTime("start", e.target.value)} /></label>
      <label>Preferred time end <input type="time" value={settingsDraft.preferredTimeRange.end} onChange={e => updatePreferredTime("end", e.target.value)} /></label>
      <label>Evening start <input type="time" value={settingsDraft.timeOfDayRanges.evening.start} onChange={e => updateEveningTime("start", e.target.value)} /></label>
      <label>Evening end <input type="time" value={settingsDraft.timeOfDayRanges.evening.end} onChange={e => updateEveningTime("end", e.target.value)} /></label>
      <label>Cinema selection
        <select value={settingsDraft.cinemaSelection} onChange={e => updateSetting("cinemaSelection", e.target.value)}>
          <option value="nearest">Nearest suitable</option><option value="best_match">Best match</option>
        </select>
      </label>
      <label>Show selection
        <select value={settingsDraft.showSelection} onChange={e => updateSetting("showSelection", e.target.value)}>
          <option value="best_match">Best match</option><option value="earliest">Earliest</option>
        </select>
      </label>
      {[
        ["allowAlternativeCinema", "Allow alternative cinemas"],
        ["allowAlternativeShowtime", "Allow alternative showtimes"],
        ["requireApprovalForAlternatives", "Require approval for alternatives"],
      ].map(([key, label]) => <label key={key}>
        <input type="checkbox" checked={settingsDraft[key]} onChange={e => updateSetting(key, e.target.checked)} /> {label}
      </label>)}
      <p>Payment and final purchase actions always remain blocked.</p>
      {settingsError && <p role="alert">{settingsError}</p>}
      <button className="primary" onClick={() => send("save-settings", settingsDraft)}>Save defaults</button>
    </section>}
    {!busy && <section className="card">
      <label htmlFor="t">What should I book?</label>
      <textarea id="t" rows="4" value={text} onChange={e => setText(e.target.value)} placeholder="Book 2 tickets for a movie in Hyderabad, near Gachibowli, tomorrow evening, under ₹1000." />
      <button className="primary" onClick={() => submit("create")}>Start task</button>
    </section>}
    {(browserTab || browserError || task?.resumeAvailable) && <section className="card">
      <h2>{browserMode === "playwright" ? "Booking browser" : "Chrome tab connection"}</h2>
      {browserTab && <p>Connected: <b>{browserTab.title}</b><br />{browserTab.url}</p>}
      {browserError && <p role="alert">{browserError}</p>}
      {browserTab && <button onClick={switchToBookMyShow}>Switch to BookMyShow tab</button>}
      {task?.resumeAvailable && status === "FAILED" &&
        <button className="primary" disabled={!socketConnected || (browserMode !== "playwright" && !browserTab)} onClick={() => send("resume-existing")}>
          {browserMode !== "playwright" && !browserTab ? "Reconnect BookMyShow tab to resume" : "Resume interrupted task"}
        </button>}
      {status === "BLOCKED" && <p>TaskPilot will not bypass a Cloudflare, CAPTCHA, queue, or other access restriction.</p>}
    </section>}
    {requirements && <section className="card">
      <h2>Booking summary</h2>
      <dl>
        <dt>Movie</dt><dd>{requirements.movie || "Needs details"}</dd>
        <dt>City</dt><dd>{requirements.city || "Needs details"}</dd>
        <dt>Location</dt><dd>{requirements.location || "Not specified"}</dd>
        <dt>Cinema</dt><dd>{requirements.cinema || "Flexible"}</dd>
        <dt>Date</dt><dd>{requirements.date || "Needs details"}</dd>
        <dt>Time</dt><dd>{requirements.time || (requirements.timeRange ? `${requirements.timeRange.start}-${requirements.timeRange.end}` : "Flexible")}</dd>
        <dt>Tickets</dt><dd>{requirements.tickets || "Needs details"}</dd>
        <dt>Seat category</dt><dd>{requirements.seatCategory || "Needs details"}</dd>
        <dt>Maximum total</dt><dd>{requirements.maxBudget ? `₹${requirements.maxBudget}` : requirements.budgetRequired ? "Needs details" : "Not specified"}</dd>
      </dl>
    </section>}
    {["WAITING_FOR_HANDOFF", "LOGIN_HANDOFF", "BLOCKED"].includes(status) && <section className="card handoff">
      <h2>{status === "BLOCKED" ? "Website blocked automation" : "Your turn in the browser"}</h2>
      <p>{status === "BLOCKED" ? task.question || "Complete the access check manually. TaskPilot will not bypass it." : "Please complete login, OTP, CAPTCHA, or manual seat selection yourself."}</p>
      <button className="primary" onClick={() => send("continue")}>I've finished this step, continue</button>
    </section>}
    {status === "PAYMENT_HANDOFF" && <section className="card handoff">
      <h2>Payment handoff</h2>
      <p>Your booking details have been checked. TaskPilot has stopped before payment. Please review the details and complete payment yourself if you wish.</p>
      <button onClick={() => send("complete")}>I handled payment myself</button>
    </section>}
    {status === "FAILED" && task.retryable && <section className="card">
      <h2>Gemini needs another attempt</h2>
      <p>The current browser tab is preserved. Retrying will inspect the page again and will not replay the last browser action.</p>
      <button className="primary" disabled={browserMode !== "playwright" && !browserTab} onClick={() => send("retry-ai")}>Retry Gemini</button>
    </section>}
    {status === "WAITING_FOR_HANDOFF" && <button className="primary" onClick={() => send("complete")}>I have the booking confirmation</button>}
    {status === "RUNNING" && <button onClick={() => send("pause")}>Pause</button>}
    {busy && <button onClick={() => send("cancel")}>Cancel task</button>}
    <button onClick={() => send("close-browser")}>Close browser</button>
    {task?.context?.decisions?.length > 0 && <details className="card">
      <summary>Decision history</summary>
      <ol>{task.context.decisions.map((decision, i) =>
        <li key={`${decision.step}-${i}`}>
          <b>{decision.automatic ? "Automatic" : "Your choice"}:</b> {decision.selectedOption} - {decision.reason}
        </li>
      )}</ol>
    </details>}
    {task?.context?.metrics && <details className="card">
      <summary>Execution metrics</summary>
      <p>Gemini requests: {task.context.metrics.llmCalls} ({task.context.metrics.llmResponseTimeMs} ms total response time)</p>
      <p>Browser actions: {task.context.metrics.browserActions}</p>
      <p>User interruptions: {task.context.metrics.userInterruptions}</p>
      <ul>{Object.entries(task.context.metrics.stepTimesMs).map(([step, durations]) =>
        <li key={step}>{step}: {durations.reduce((total, duration) => total + duration, 0)} ms across {durations.length} step(s)</li>
      )}</ul>
    </details>}
    <section className="card">
      <h2>Action history</h2>
      <ol>{events.map((e, i) => <li key={i}><time>{new Date(e.at).toLocaleTimeString()}</time> {e.message}</li>)}</ol>
    </section>
  </main>;
}

createRoot(document.getElementById("root")).render(<App />);
