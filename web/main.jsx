import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import "./style.css";

const socket = io("http://127.0.0.1:3001");
const send = (name, value) => socket.emit(name, value);

function statusLabel(status) {
  const labels = {
    WAITING_FOR_REQUIREMENTS: "Waiting for details",
    WAITING_FOR_USER: "Waiting for manual action",
    WAITING_FOR_APPROVAL: "Waiting for approval",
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
  const [{ task, events, browserMode }, setState] = useState({ events: [], browserMode: "chrome-extension" });
  const [text, setText] = useState("");
  const [browserTab, setBrowserTab] = useState(null);
  const [browserError, setBrowserError] = useState("");
  useEffect(() => {
    socket.on("state", setState);
    const extensionId = new URLSearchParams(location.search).get("extensionId");
    const tabIdValue = new URLSearchParams(location.search).get("tabId");
    const tabId = Number(tabIdValue);
    if (extensionId && tabIdValue && Number.isInteger(tabId)) {
      sessionStorage.setItem("taskpilot-extension-id", extensionId);
      sessionStorage.setItem("taskpilot-bms-tab-id", String(tabId));
      window.chrome?.runtime?.sendMessage(extensionId, { type: "OBSERVE_TAB", tabId }, result => {
        const runtimeError = window.chrome?.runtime?.lastError;
        if (runtimeError || result?.error) {
          setBrowserError(result?.error || runtimeError.message);
          return;
        }
        setBrowserTab({ url: result.url, title: result.title });
        socket.emit("connect-browser-tab", tabId);
      });
    }
    const forwardExtensionCommand = command => {
      const currentExtensionId = sessionStorage.getItem("taskpilot-extension-id");
      const currentTabId = Number(sessionStorage.getItem("taskpilot-bms-tab-id"));
      if (!currentExtensionId || !Number.isInteger(currentTabId)) {
        socket.emit("extension-result", { requestId: command.requestId, error: "Connect a BookMyShow tab first." });
        return;
      }
      window.chrome?.runtime?.sendMessage(currentExtensionId, {
        type: command.kind === "observe" ? "OBSERVE_TAB" : "ACT_TAB",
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
      if (result?.error) setBrowserError(result.error);
      else setBrowserTab({ url: result.url, title: result.title });
    };
    socket.on("extension-command", forwardExtensionCommand);
    socket.on("browser-connected", onBrowserConnected);
    return () => {
      socket.off("state", setState);
      socket.off("extension-command", forwardExtensionCommand);
      socket.off("browser-connected", onBrowserConnected);
    };
  }, []);
  const status = task?.status;
  const busy = ["REQUIREMENTS_COLLECTION", "WAITING_FOR_REQUIREMENTS", "WAITING_FOR_USER", "BOOKING_SUMMARY", "WAITING_FOR_APPROVAL", "OPENING_BOOKMYSHOW", "MOVIE_DISCOVERY", "CINEMA_DISCOVERY", "SHOW_SELECTION", "LOGIN_HANDOFF", "SEAT_SELECTION", "SEAT_VERIFICATION", "PRICE_VERIFICATION", "FINAL_SUMMARY", "PAYMENT_HANDOFF", "WAITING_FOR_HANDOFF", "BLOCKED", "RUNNING"].includes(status);
  const submit = name => { send(name, text); setText(""); };
  const switchToBookMyShow = () => {
    const extensionId = sessionStorage.getItem("taskpilot-extension-id");
    const tabId = Number(sessionStorage.getItem("taskpilot-bms-tab-id"));
    if (!extensionId || !Number.isInteger(tabId)) return setBrowserError("Connect a BookMyShow tab using the extension first.");
    window.chrome?.runtime?.sendMessage(extensionId, { type: "ACTIVATE_TAB", tabId }, result => {
      const runtimeError = window.chrome?.runtime?.lastError;
      if (runtimeError || result?.error) setBrowserError(result?.error || runtimeError.message);
    });
  };
  const requirements = task?.requirements;
  return <main>
    <header><h1>TaskPilot</h1><p>Personal booking assistant with a payment boundary</p></header>
    {!busy && <section className="card">
      <label htmlFor="t">What should I book?</label>
      <textarea id="t" rows="4" value={text} onChange={e => setText(e.target.value)} placeholder="Book 2 tickets for a movie in Hyderabad, near Gachibowli, tomorrow evening, under ₹1000." />
      <button className="primary" onClick={() => submit("create")}>Start task</button>
    </section>}
    {(browserTab || browserError) && <section className="card">
      <h2>Chrome tab connection</h2>
      {browserTab && <p>Connected: <b>{browserTab.title}</b><br />{browserTab.url}</p>}
      {browserError && <p role="alert">{browserError}</p>}
      {browserTab && <button onClick={switchToBookMyShow}>Switch to BookMyShow tab</button>}
      {browserTab && task?.approved && ["FAILED", "BLOCKED", "WAITING_FOR_USER", "WAITING_FOR_HANDOFF", "LOGIN_HANDOFF"].includes(status) &&
        <button className="primary" onClick={() => send("resume-existing")}>Inspect and resume this task</button>}
      {status === "BLOCKED" && <p>TaskPilot will not bypass a Cloudflare, CAPTCHA, queue, or other access restriction.</p>}
    </section>}
    {task && <section className="status card">
      <span className="badge">{statusLabel(status)}</span>
      <p><b>Request:</b> {task.prompt}</p>
    </section>}
    {requirements && <section className="card">
      <h2>Booking summary</h2>
      <dl>
        <dt>Movie</dt><dd>{requirements.movie || "Needs details"}</dd>
        <dt>City</dt><dd>{requirements.city || "Needs details"}</dd>
        <dt>Cinema</dt><dd>{requirements.cinema || "Flexible"}</dd>
        <dt>Date</dt><dd>{requirements.date || "Needs details"}</dd>
        <dt>Time</dt><dd>{requirements.time || "Flexible"}</dd>
        <dt>Tickets</dt><dd>{requirements.tickets || "Needs details"}</dd>
        <dt>Seat category</dt><dd>{requirements.seatCategory || "Needs details"}</dd>
        <dt>Maximum total</dt><dd>{requirements.maxBudget ? `₹${requirements.maxBudget}` : "Needs details"}</dd>
      </dl>
    </section>}
    {["WAITING_FOR_REQUIREMENTS", "WAITING_FOR_USER"].includes(status) && <section className="card">
      <label htmlFor="a">{task.question}</label>
      {task.options?.map(o => <button key={o} onClick={() => send("answer", o)}>{o}</button>)}
      <input id="a" value={text} onChange={e => setText(e.target.value)} />
      <button className="primary" onClick={() => submit("answer")}>Continue</button>
      {status === "WAITING_FOR_USER" && <button onClick={() => send("continue")}>I've finished this step, continue</button>}
    </section>}
    {status === "WAITING_FOR_APPROVAL" && <section className="card approval">
      <h2>Approval required</h2>
      <p>No browser navigation has started.</p>
      <button className="primary" disabled={browserMode !== "playwright" && !browserTab} onClick={() => send("approve", "yes")}>
        {browserMode !== "playwright" && !browserTab ? "Connect Chrome tab to continue" : "Yes — start BookMyShow"}
      </button>
      <button onClick={() => send("cancel")}>Cancel</button>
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
      <h2>Gemini is temporarily unavailable</h2>
      <p>The current browser tab is preserved. Retrying will inspect the page again and will not replay the last browser action.</p>
      <button className="primary" disabled={browserMode !== "playwright" && !browserTab} onClick={() => send("retry-ai")}>Retry Gemini</button>
    </section>}
    {status === "WAITING_FOR_HANDOFF" && <button className="primary" onClick={() => send("complete")}>I have the booking confirmation</button>}
    {status === "RUNNING" && <button onClick={() => send("pause")}>Pause</button>}
    {busy && <button onClick={() => send("cancel")}>Cancel task</button>}
    <button onClick={() => send("close-browser")}>Close browser</button>
    <section className="card">
      <h2>Action history</h2>
      <ol>{events.map((e, i) => <li key={i}><time>{new Date(e.at).toLocaleTimeString()}</time> {e.message}</li>)}</ol>
    </section>
  </main>;
}

createRoot(document.getElementById("root")).render(<App />);
