import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import "./style.css";

const socket = io("http://127.0.0.1:3001");
const terminalStatuses = new Set(["FAILED", "CANCELLED", "PAYMENT_HANDOFF"]);

function statusLabel(status) {
  return status?.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase()) || "Ready";
}

function App() {
  const [task, setTask] = useState(null);
  const [settings, setSettings] = useState(null);
  const [instruction, setInstruction] = useState("");
  const [screenshotConsent, setScreenshotConsent] = useState(false);
  const [answer, setAnswer] = useState("");
  const [extensionId, setExtensionId] = useState(
    new URLSearchParams(location.search).get("extensionId") ||
    sessionStorage.getItem("taskpilot-extension-id") ||
    "",
  );
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(socket.connected);
  const pending = useRef(new Map());

  const applyResponse = response => {
    if (!response?.ok) {
      setError(response?.error || "The TaskPilot command failed.");
      return;
    }
    setError("");
    if (response.state) {
      setTask(response.state.task || null);
      setSettings(response.state.settings || null);
    } else if (response.task) {
      setTask(response.task);
    }
  };

  const request = message => {
    if (!socket.connected) {
      setError("TaskPilot relay is disconnected. Wait for it to reconnect.");
      return;
    }
    if (!sessionStorage.getItem("taskpilot-extension-id")) {
      setError("Enter the TaskPilot extension ID and connect before sending commands.");
      return;
    }
    setError("");
    const requestId = crypto.randomUUID();
    pending.current.set(requestId, true);
    socket.emit("task-command", { requestId, message });
  };

  useEffect(() => {
    const forwardCommand = command => {
      if (!command || typeof command.requestId !== "string" ||
          !command.message || typeof command.message !== "object") return;
      const currentExtensionId = sessionStorage.getItem("taskpilot-extension-id");
      if (!currentExtensionId || !window.chrome?.runtime?.sendMessage) {
        socket.emit("extension-result", {
          requestId: command.requestId,
          response: { ok: false, error: "Connect the TaskPilot Chrome extension to this page first." },
        });
        return;
      }
      window.chrome.runtime.sendMessage(currentExtensionId, command.message, response => {
        const runtimeError = window.chrome?.runtime?.lastError;
        socket.emit("extension-result", {
          requestId: command.requestId,
          response: runtimeError
            ? { ok: false, error: runtimeError.message }
            : response && typeof response === "object"
              ? response
              : { ok: false, error: "The extension returned no valid response." },
        });
      });
    };
    const receiveResult = result => {
      if (!result || typeof result.requestId !== "string" || !pending.current.has(result.requestId)) return;
      pending.current.delete(result.requestId);
      applyResponse(result.response);
    };
    const onConnect = () => {
      setConnected(true);
      if (sessionStorage.getItem("taskpilot-extension-id")) {
        request({ type: "GET_STATE" });
      }
    };
    const onDisconnect = () => setConnected(false);
    socket.on("extension-command", forwardCommand);
    socket.on("task-command-result", receiveResult);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    if (socket.connected && sessionStorage.getItem("taskpilot-extension-id")) {
      request({ type: "GET_STATE" });
    }
    return () => {
      socket.off("extension-command", forwardCommand);
      socket.off("task-command-result", receiveResult);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, [extensionId]);

  useEffect(() => {
    if (!connected || !extensionId.trim()) return undefined;
    const timer = setInterval(() => request({ type: "GET_STATE" }), 1500);
    return () => clearInterval(timer);
  }, [connected, extensionId]);

  const connectExtension = () => {
    const value = extensionId.trim();
    if (!/^[a-p]{32}$/.test(value)) {
      setError("Enter the 32-character ID shown for TaskPilot at chrome://extensions.");
      return;
    }
    if (!window.chrome?.runtime?.sendMessage) {
      setError("Open this page in Chrome to connect the extension.");
      return;
    }
    sessionStorage.setItem("taskpilot-extension-id", value);
    setExtensionId(value);
    setError("");
    request({ type: "GET_STATE" });
  };

  const status = task?.status;
  const busy = Boolean(task && !terminalStatuses.has(status));
  const requirementPending = status === "WAITING_FOR_REQUIREMENTS";
  const userHandoff = ["WAITING_FOR_USER", "LOGIN_HANDOFF", "BLOCKED"].includes(status);
  const requestDetails = task?.request;

  return <main>
    <header>
      <h1>TaskPilot</h1>
      <p>Booking assistant with a strict stop-before-payment boundary</p>
      <button onClick={() => request({ type: "OPEN_OPTIONS" })}>Extension settings</button>
    </header>

    {!sessionStorage.getItem("taskpilot-extension-id") && <section className="card">
      <h2>Connect the Chrome extension</h2>
      <p>Find the TaskPilot ID at <code>chrome://extensions</code>. The web app can send commands only to that extension from this exact local origin.</p>
      <label htmlFor="extension-id">Extension ID</label>
      <input id="extension-id" value={extensionId} onChange={event => setExtensionId(event.target.value)} />
      <button className="primary" onClick={connectExtension}>Connect</button>
    </section>}

    {task && <section className="card live-panel" role="status" aria-live="polite">
      <div className="live-heading"><h2>Task state</h2><span className="badge">{statusLabel(status)}</span></div>
      <p>{task.currentStep || task.activity?.at(-1)?.message || "Task is ready."}</p>
      <p>Screenshot sharing for this task: {task.screenshotConsent?.granted
        ? `consented for ${task.screenshotConsent.recipient === "openai" ? "OpenAI" : "Google Gemini"}`
        : "off"}.</p>
      {typeof task.bookingTabId === "number" &&
        <button onClick={() => request({ type: "FOCUS_TAB" })}>Show BookMyShow tab</button>}
    </section>}

    {status === "WAITING_FOR_APPROVAL" && <section className="card approval">
      <h2>Review before browser actions</h2>
      <p>{task.currentStep}</p>
      <p>TaskPilot will ask before proceeding and will stop before checkout or payment.</p>
      <button className="primary" disabled={!connected} onClick={() => request({ type: "APPROVE_TASK" })}>Approve and continue</button>
      <button disabled={!connected} onClick={() => request({ type: "CANCEL_TASK" })}>Cancel</button>
    </section>}

    {requirementPending && <section className="card user-prompt">
      <label htmlFor="answer">{task.pendingQuestion}</label>
      <input id="answer" value={answer} onChange={event => setAnswer(event.target.value)} />
      <button className="primary" disabled={!connected || !answer.trim()} onClick={() => {
        request({ type: "ANSWER_REQUIREMENT", answer });
        setAnswer("");
      }}>Continue</button>
    </section>}

    {status === "WAITING_FOR_DECISION" && <section className="card user-prompt">
      <h2>Choose an option</h2>
      {task.decisionOptions?.map(option => <button key={option.id} disabled={!connected} onClick={() =>
        request({ type: "CHOOSE_OPTION", optionId: option.id })
      }>{option.label}{option.details ? ` — ${option.details}` : ""}</button>)}
    </section>}

    {userHandoff && <section className="card handoff">
      <h2>{status === "BLOCKED" ? "Website blocked automation" : "Your turn in the browser"}</h2>
      <p>{task.pendingQuestion || task.currentStep}</p>
      {status !== "LOGIN_HANDOFF" && <p>TaskPilot will not bypass login, OTP, CAPTCHA, queues, or other website protections.</p>}
      <button className="primary" disabled={!connected} onClick={() => request({ type: "CONTINUE_TASK" })}>Re-inspect and continue</button>
    </section>}

    {status === "PAYMENT_HANDOFF" && <section className="card handoff">
      <h2>Payment handoff</h2>
      <p>{task.currentStep} TaskPilot will not click Pay or initiate a purchase.</p>
    </section>}

    {status === "PRICE_HANDOFF" && <section className="card handoff">
      <h2>Booking details ready for review</h2>
      <p>{task.currentStep} TaskPilot has stopped before checkout or payment.</p>
      {task.priceBreakdown?.seatLabels?.length > 0 &&
        <p>Selected seats: {task.priceBreakdown.seatLabels.join(", ")}</p>}
    </section>}

    {status === "FAILED" && <section className="card" role="alert">
      <h2>Task stopped</h2>
      <p>{task.error || task.currentStep}</p>
    </section>}

    {task && <section className="status card">
      <span className="badge">{statusLabel(status)}</span>
      <p><b>Request:</b> {task.instruction}</p>
      {requestDetails && <dl>
        <dt>Movie</dt><dd>{requestDetails.movie || "Not specified"}</dd>
        <dt>City</dt><dd>{requestDetails.city || "Not specified"}</dd>
        <dt>Cinema</dt><dd>{requestDetails.cinema || requestDetails.location || "Flexible"}</dd>
        <dt>Date</dt><dd>{requestDetails.date || "Not specified"}</dd>
        <dt>Time</dt><dd>{requestDetails.timeRange
          ? `${requestDetails.timeRange.start}–${requestDetails.timeRange.end}` : "Not specified"}</dd>
        <dt>Tickets</dt><dd>{requestDetails.ticketCount ?? "Not specified"}</dd>
        <dt>Seat category</dt><dd>{requestDetails.seatCategory || "Not specified"}</dd>
        <dt>Maximum total</dt><dd>{requestDetails.maxTotal ? `₹${requestDetails.maxTotal}` : "Not specified"}</dd>
      </dl>}
    </section>}

    {task?.activity?.length > 0 && <section className="card">
      <h2>Activity</h2>
      <ol>{task.activity.map((entry, index) =>
        <li key={`${entry.at}-${index}`}><time>{new Date(entry.at).toLocaleTimeString()}</time> {entry.message}</li>
      )}</ol>
    </section>}

    {settings && <p className="card">Automation preferences are stored by the extension and are not sent through the relay.</p>}
    {error && <p role="alert" className="card">{error}</p>}

    {!busy && <section className="card">
      <label htmlFor="instruction">What should TaskPilot do?</label>
      <textarea id="instruction" rows="4" value={instruction} onChange={event => setInstruction(event.target.value)}
        placeholder="Book 2 tickets for a movie in Hyderabad, tomorrow evening, under ₹1000." />
      <label className="consent-option">
        <input type="checkbox" checked={screenshotConsent} onChange={event => setScreenshotConsent(event.target.checked)} />
        <span>
          Allow relevant browser screenshots to be shared with {
            settings?.provider === "openai" ? "OpenAI" : settings?.provider === "gemini" ? "Google Gemini" : "the configured AI provider"
            } for this task. This is off by default; consent is recorded, but screenshot uploads are not active yet.
        </span>
      </label>
      <button className="primary" disabled={!connected || !instruction.trim()} onClick={() => {
        request({ type: "START_TASK", instruction, screenshotConsent });
        setInstruction("");
        setScreenshotConsent(false);
      }}>Start task</button>
    </section>}

    {busy && <button className="danger" disabled={!connected} onClick={() => request({ type: "CANCEL_TASK" })}>Cancel task</button>}
  </main>;
}

createRoot(document.getElementById("root")).render(<App />);
