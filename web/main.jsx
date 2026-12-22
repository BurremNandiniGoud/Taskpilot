import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import "./style.css";
import { launchTarget, apps, requestedCourse } from "./launch.ts";
import { openCommand, publicAddress } from "./open-command.ts";
import { seatPositions } from "../browser-extension/src/shared/seat-position.ts";
import { commonCategories } from "../browser-extension/src/shared/booking-preferences.ts";
import { opensBookingPanel } from "../browser-extension/src/shared/live-panel.ts";
import { tabCommand } from "../browser-extension/src/shared/browser-command.ts";
import { VoiceInput } from "../browser-extension/src/ui/voice-input.tsx";

const socket = io("http://127.0.0.1:3001");
const terminalStatuses = new Set(["FAILED", "CANCELLED", "PAYMENT_HANDOFF"]);

function statusLabel(status) {
  return status?.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase()) || "Ready";
}

function App() {
  const [mode, setMode] = useState("booking");
  const [task, setTask] = useState(null);
  const [settings, setSettings] = useState(null);
  const [instruction, setInstruction] = useState("");
  const [dictating, setDictating] = useState(false);
  const [screenshotConsent, setScreenshotConsent] = useState(false);
  const [answer, setAnswer] = useState("");
  const [extensionId, setExtensionId] = useState(
    new URLSearchParams(location.search).get("extensionId") ||
    sessionStorage.getItem("taskpilot-extension-id") ||
    "",
  );
  const [error, setError] = useState("");
  const [panelUnavailable, setPanelUnavailable] = useState(false);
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

  const openBookingPanel = async () => {
    try {
      const id = sessionStorage.getItem("taskpilot-extension-id");
      const response = id && await window.chrome.runtime.sendMessage(id, { type: "OPEN_BOOKING_PANEL" });
      setPanelUnavailable(!response?.ok);
    } catch {
      setPanelUnavailable(true);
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
    // The socket round trip loses the user gesture needed to open the panel.
    if (opensBookingPanel(message.type)) void openBookingPanel();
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
    // The local socket can connect between the initial render and this effect.
    setConnected(socket.connected);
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
  const savedInstruction = status === "FAILED" && task.bookingTabId === undefined &&
    !task.request?.movie ? task.instruction : "";
  useEffect(() => {
    if (savedInstruction) setInstruction(draft => draft || savedInstruction);
  }, [savedInstruction]);

  return <main>
    <header>
      <h1>TaskPilot</h1>
      <nav aria-label="Task type">
        <button className={mode === "booking" ? "primary" : ""} aria-pressed={mode === "booking"} onClick={() => setMode("booking")}>Movie booking</button>
        <button className={mode === "browser" ? "primary" : ""} aria-pressed={mode === "browser"} onClick={() => setMode("browser")}>Browser agent</button>
      </nav>
      {mode === "booking" && <button onClick={() => request({ type: "OPEN_OPTIONS" })}>Extension settings</button>}
    </header>
    <div hidden={mode !== "browser"}><BrowserAgent connected={connected} active={mode === "browser"} /></div>
    <div hidden={mode !== "booking"}>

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
    {panelUnavailable && <p className="card" role="status">
      The side panel could not open automatically. Click TaskPilot in the browser toolbar and choose Live panel.
    </p>}

    {status === "WAITING_FOR_APPROVAL" && <section className="card approval">
      <h2>Review before browser actions</h2>
      <p>{task.currentStep}</p>
      <p>TaskPilot will ask before proceeding and will stop before checkout or payment.</p>
      {task.screenshotConsent?.granted && task.screenshotConsent.recipient === "gemini" &&
        <p>For automatic seat selection, choose <strong>Approve and auto-select seats</strong> in the TaskPilot side panel.</p>}
      <button className="primary" disabled={!connected} onClick={() => request({ type: "APPROVE_TASK" })}>Approve and continue</button>
      <button disabled={!connected} onClick={() => request({ type: "CANCEL_TASK" })}>Cancel</button>
    </section>}

    {requirementPending && <section className="card user-prompt">
      <label htmlFor="answer">{task.pendingQuestion}</label>
      {task.pendingField === "seatCategory" && (task.seatCategoryOptions ?? commonCategories.map(name => ({name}))).map(({name, price}) =>
        <button key={name} type="button" disabled={dictating} aria-pressed={answer===name}
          className={answer===name ? "primary" : ""} onClick={()=>setAnswer(name)}>
          {name}{price !== undefined && " · ₹" + price + " per ticket"}</button>)}
      {task.pendingField==="seatPosition" && <>
        {seatPositions.map(position=><button key={position} type="button" disabled={dictating} aria-pressed={answer===position}
          className={answer===position ? "primary" : ""} onClick={()=>setAnswer(position)}>{position}</button>)}
        <p>Front and back require a visible screen marker. You can also enter a row or adjacent seat numbers.</p>
      </>}
      <input id="answer" value={answer} readOnly={dictating} maxLength={500} onChange={event => setAnswer(event.target.value)} />
      <VoiceInput targetId="answer" field={task.pendingField} onChange={setAnswer}
        disabled={mode !== "booking"} onListeningChange={setDictating} />
      <button className="primary" disabled={dictating || !connected || !answer.trim()} onClick={() => {
        request({ type: "ANSWER_REQUIREMENT", answer });
        setAnswer("");
      }}>Continue</button>
    </section>}

    {["WAITING_FOR_SEAT_ANALYSIS","WAITING_FOR_SEAT_APPROVAL"].includes(status) && <section className="card handoff">
      <h2>Review the seat map in TaskPilot</h2>
      <p>Scroll down in BookMyShow to check lower rows, then use the side panel to send the new view to Gemini.</p>
      <p>Bring the BookMyShow tab to the front and review <strong>Movie booking</strong> in the side panel.
        {status === "WAITING_FOR_SEAT_APPROVAL"
          ? " Check the highlighted seats before approving any clicks."
          : " Check the seat map and screenshot permission before continuing with Gemini."}</p>
      <button className="primary" onClick={openBookingPanel}>Open TaskPilot side panel</button>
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
        <dt>Seat position</dt><dd>{requestDetails.seatPosition || "Not specified"}</dd>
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
      <textarea id="instruction" rows="4" value={instruction} readOnly={dictating} maxLength={2000} onChange={event => setInstruction(event.target.value)}
        placeholder="Book 2 tickets for a movie in Hyderabad, tomorrow evening, under ₹1000." />
      <VoiceInput targetId="instruction" field="booking" onChange={setInstruction} disabled={mode !== "booking"} onListeningChange={setDictating} />
      {settings?.apiKeysConfigured?.[settings.provider] && <label className="consent-option">
        <input type="checkbox" checked={screenshotConsent} onChange={event => setScreenshotConsent(event.target.checked)} />
        <span>
          Allow relevant browser screenshots to be shared with {
            settings?.provider === "openai" ? "OpenAI" : settings?.provider === "gemini" ? "Google Gemini" : "the configured AI provider"
            } for this task. With Gemini, TaskPilot will automatically look for preferred seats on visual maps. You approve the proposed seats before it clicks.
        </span>
      </label>}
      <button className="primary" disabled={dictating || !connected || !instruction.trim()} onClick={() => {
        request({ type: "START_TASK", instruction, screenshotConsent });
        setInstruction("");
        setScreenshotConsent(false);
      }}>Start task</button>
    </section>}

    {busy && <button className="danger" disabled={!connected} onClick={() => request({ type: "CANCEL_TASK" })}>Cancel task</button>}
    </div>
  </main>;
}

function BrowserAgent({ connected, active }) {
  const [dictating, setDictating] = useState(false);
  const [finding, setFinding] = useState(false);
  const [connector, setConnector] = useState(null);
  useEffect(() => {
    const root = document.documentElement;
    const refresh = () => setConnector(root.dataset.taskpilotClassroom && window.chrome?.runtime?.sendMessage
      ? root.dataset.taskpilotClassroomVersion || "older" : null);
    const observer = new MutationObserver(refresh);
    observer.observe(root, {attributes:true, attributeFilter:["data-taskpilot-classroom","data-taskpilot-classroom-version"]});
    refresh();
    return () => observer.disconnect();
  }, []);
  const pendingTab = useRef(null);
  const [steps, setSteps] = useState([]);
  const [goal, setGoal] = useState("");
  const [state, setState] = useState(null);
  const tabTask = tabCommand(goal);
  const course = !tabTask && requestedCourse(goal);
  const command = openCommand(goal);
  const [address,setAddress] = useState("");
  const [shortcut,setShortcut] = useState(null);
  function openBrowserPanel() {
    const id = document.documentElement.dataset.taskpilotClassroom;
    if (id && window.chrome?.runtime?.sendMessage)
      void window.chrome.runtime.sendMessage(id, {type:"OPEN_ASSISTANT"}).catch(()=>{});
  }
  function openAddress(url, key, hint) {
    openBrowserPanel();
    const tab = window.open(url,"_blank");
    if (tab) tab.opener = null;
    setShortcut(key);
    setSteps([]);
    setState({status:tab ? "Tab requested" : "Open link",url,launch:true,
      message:tab ? hint || "Check the new tab." : "Your browser blocked the new tab. Use this link."});
  }
  async function openInstalled(name) {
    setFinding(true);
    setState({status:"Waiting for Windows",message:"Confirm opening "+name+" in the Windows dialog."});
    try {
      const result = await socket.timeout(65000).emitWithAck("apps:open",name);
      setState({status:result.requested ? "Launch requested" : "Stopped",
        message:result.error || (result.requested ? "Windows received the request to open "+name+"." : "Launch cancelled.")});
    } catch { setState({status:"Stopped",message:"No confirmation from Windows. Check the desktop."}); }
    finally { setFinding(false); }
  }
  const classroom = "https://classroom.google.com/";
  function openClassroom(needsExtension) {
    setSteps([]);
    openBrowserPanel();
    const tab = window.open(classroom, "_blank");
    if (tab) tab.opener = null;
    setState({
      status:needsExtension ? "Class selection unavailable" : tab ? "Classroom tab requested" : "Open Classroom below",
      url:classroom, launch:true,
      message:(tab ? "Sign in if prompted." : "Your browser blocked the tab. Click the link below.") +
        (needsExtension ? " Only the homepage can open. Load or reload the TaskPilot dist folder in your extensions page and refresh TaskPilot." : "")
    });
  }
  async function runGoal(goal) {
    goal = goal.trim();
    const tab = tabCommand(goal);
    const course = requestedCourse(goal);
    const request = openCommand(goal);
    setShortcut(null);
    setAddress("");
    if (tab) {
      // Send directly from the click so Chrome can open the panel in this
      // window. Never start a separate Playwright browser for these commands.
      const id = document.documentElement.dataset.taskpilotClassroom;
      if (!id || !window.chrome?.runtime?.sendMessage) {
        return openAddress(tab.url, undefined, "Load the TaskPilot extension from dist and refresh this page for the live panel and automatic video playback.");
      }
      setSteps([]);
      setFinding(true);
      setState({status:"Opening tab",message:"Follow this task in the TaskPilot side panel."});
      try {
        const reply = await window.chrome.runtime.sendMessage(id, {type:"RUN_BROWSER", instruction:goal});
        if (!reply?.ok) throw new Error(reply?.error || "Could not start the browser task.");
        setState({status:"Tab opened", message:reply.panel
          ? "Check the Browser agent side panel for the result."
          : "Open TaskPilot, select Browser agent and click Live panel to see the result."});
      } catch (error) {
        setState({status:"Check extension",message:(error.message || "Could not reach TaskPilot.") +
          " Reload the TaskPilot extension and refresh this page, or open the link below.",url:tab.url,launch:true});
      } finally { setFinding(false); }
      return;
    }
    if (request?.kind === "invalid") {
      setSteps([]);
      setState({status:"Check destination",message:"Enter an app name or a public HTTPS address. Local paths and shell commands are unsupported."});
      return;
    }
    if (request?.kind === "url") return openAddress(request.url);
    if (request?.kind === "directory") goal = "Open "+request.name;
    if (request?.kind === "lookup") {
      const key = "taskpilot.site."+request.name.toLowerCase();
      const saved = publicAddress(localStorage.getItem(key) || "");
      if (!request.desktop && saved) return openAddress(saved,key);
      setFinding(true);
      setSteps([]);
      setState({status:"Looking up apps",message:"Checking Windows for "+request.name});
      let result;
      try { result = await socket.timeout(15000).emitWithAck("apps:lookup",request.name); }
      catch { result = {error:"Could not reach the local app directory."}; }
      finally { setFinding(false); }
      setState({status:"Choose destination",lookup:request.name,matches:result.matches,
        message:result.error || (result.matches.length ? "Select an installed app or choose a website." : "No matching Start menu app. Search the web or save a website for this name.")});
      return;
    }
      if (course) {
        setSteps([]);
        const id = document.documentElement.dataset.taskpilotClassroom;
        if (!id || !window.chrome?.runtime?.sendMessage) {
          openClassroom(true);
          return;
        }
        setFinding(true);
        setState({status:"Finding class",message:"Checking the Classroom tab for "+course});
        try {
          const reply = await window.chrome.runtime.sendMessage(id,{type:"OPEN_COURSE",course});
          setState({status:reply.opened ? "Class opened" : reply.error ? "Stopped" : "Your turn",
            message:reply.error || reply.message, ...(reply.error ? {url:classroom,launch:true} : {})});
        } catch {
          openClassroom(true);
        } finally { setFinding(false); }
        return;
      }
      const target = launchTarget(goal);
      if (target?.url === classroom) return openClassroom(false);
      if (target) {
        openBrowserPanel();
        const tab = window.open("about:blank", "_blank");
        if (tab) {
          tab.opener = null;
          tab.document.body.textContent = "TaskPilot is checking the destination…";
        }
        pendingTab.current = {tab,url:target.url};
      }
      setSteps([]);
      setState({status:"Running", message:"Starting…"});
      socket.emit("agent:start", goal.trim());
  }
  const running = finding || state?.status === "Running";
  const busy = running || dictating;
  useEffect(() => {
    const discard = () => {
      pendingTab.current?.tab?.close();
      pendingTab.current = null;
    };
    const reset = () => {
      discard();
      setState({ status: "Stopped", message: "Server disconnected. Session ended." });
    };
    const update = event => {
      if (event.status === "Destination") {
        const pending = pendingTab.current;
        if (!pending || pending.url !== event.url) {
          discard();
          setState({status:"Stopped",message:"Destination did not match the request."});
          return;
        }
        pendingTab.current = null;
        const opened = pending.tab && !pending.tab.closed;
        if (opened) pending.tab.location.replace(pending.url);
        setState({status:opened ? "Tab opened" : "Open link",url:pending.url,
          message:opened ? event.message + " was sent to a new tab. Sign in there if prompted." :
            "The new tab was blocked or closed. Use the link below.", launch:true});
        return;
      }
      if (event.status === "Stopped") discard();
      setState(event);
      if (event.status === "Running") setSteps(previous => [...previous,event.message]);
    };
    socket.on("agent:update", update);
    socket.on("disconnect", reset);
    return () => {
      socket.off("agent:update", update);
      socket.off("disconnect", reset);
      discard();
    };
  }, []);
  return <section className="card">
    <h2>Browser agent</h2>
    <button disabled={busy} onClick={async ()=>{
      try {
        const id=document.documentElement.dataset.taskpilotClassroom;
        if (!id || !(await window.chrome.runtime.sendMessage(id,{type:"OPEN_ASSISTANT"}))?.ok) throw new Error();
        setState({status:"Browser agent",message:"Use the side panel beside your tabs."});
      } catch {
        setState({status:"Open the extension",message:"Load or reload the TaskPilot dist folder in Edge or Chrome extensions, then click TaskPilot → Live panel."});
      }
    }}>Open live panel</button>
    <p>Open a website, a full HTTPS link or a Windows app. Try “Open VS Code” or “Open python.org”. Windows asks before launching a program.</p>
    <p className="classroom-connector">{connector && connector !== "older"
      ? "Classroom extension connected · v"+connector+" · Try “Open Compilers class” or “Open CS516L class”."
      : (connector ? "Older Classroom extension detected." : "Classroom extension not detected.")+
        " To open a specific class, load or reload TaskPilot’s dist folder in edge://extensions or chrome://extensions and refresh here."}</p>
    <button disabled={busy} onClick={()=>openClassroom(false)}>Google Classroom</button>
    <button disabled={busy} onClick={()=>{ const command="Open Google Classroom and view my CN classroom"; setGoal(command); runGoal(command); }}>Find CN class</button>
    <button disabled={busy} onClick={()=>runGoal("Open Classroom assignments")}>Classroom to-do</button>
    <details><summary>More apps</summary>
      {apps.slice(2).map(([name])=><button disabled={busy} key={name} onClick={()=>{setGoal("Open "+name);runGoal("Open "+name);}}>{name}</button>)}
    </details>
    <p>Search YouTube, Google, Wikipedia or MDN in a new tab. With the extension connected, TaskPilot shows progress beside the tab. Allow YouTube access if prompted for playback.</p>
    <p>For YouTube, Wikipedia or MDN, try “open the first result” or “open the closest result”. Tasks marked “Run in separate browser” use isolated Chromium.</p>
    <button disabled={busy} onClick={() => setGoal("Search YouTube for Python tutorials and open the closest result")}>Try a multi-step example</button>
    <button disabled={busy} onClick={() => setGoal("Open YouTube and play Python tutorials")}>Try YouTube playback</button>
    <label htmlFor="browser-goal">Browser instruction</label>
    <textarea id="browser-goal" rows="3" maxLength={500} disabled={running} readOnly={dictating}
      value={goal} onChange={event => setGoal(event.target.value)}
      placeholder="Open YouTube and search for Python tutorials" />
    <VoiceInput targetId="browser-goal" field="command" onChange={setGoal} disabled={!active || running} onListeningChange={setDictating} />
    {course && <p>The TaskPilot extension will look for “{course}” in your visible Classroom courses. Class names stay in your browser.</p>}
    <button className="primary" disabled={(!connected && !tabTask && !course && command?.kind !== "url" && launchTarget(goal)?.url !== classroom) || busy || !goal.trim()} onClick={() => runGoal(goal)}>{tabTask ? "Open in new tab" : course ? "Find and open class" : command?.kind === "lookup" ? "Find app or website" : command ? "Open in new tab" : "Run in separate browser"}</button>
    {(!finding && (running || state?.status === "Verified")) && <button onClick={() => socket.emit("agent:stop")}>
      {running ? "Cancel" : "Close browser"}</button>}
    {!connected && !tabTask && <p>Waiting for the local server.</p>}
    {steps.length > 0 && <details><summary>Activity ({steps.length})</summary>
      <ol>{steps.map((step,i)=><li key={i}>{step}</li>)}</ol></details>}
    {state && <div role="status" aria-live="polite">
      <span className="badge">{state.status}</span>
      <p>{state.message}</p>
      {state.lookup && <div>
        {state.matches?.map(name=><button key={name} onClick={()=>openInstalled(name)}>Open {name} on Windows</button>)}
        <p><a href={"https://www.google.com/search?q="+encodeURIComponent(state.lookup+" official website")} target="_blank" rel="noopener noreferrer">Search for {state.lookup} on Google</a></p>
        <label htmlFor="site-address">Remember a homepage for {state.lookup} in this browser</label>
        <input id="site-address" value={address} onChange={e=>setAddress(e.target.value)} placeholder="https://example.org" />
        <button disabled={!publicAddress(address)} onClick={()=>{
          const url = new URL(publicAddress(address)).origin+"/";
          const key="taskpilot.site."+state.lookup.toLowerCase();
          localStorage.setItem(key,url);
          openAddress(url,key);
        }}>Save and open homepage</button>
      </div>}
      {shortcut && state.launch && <button onClick={()=>{localStorage.removeItem(shortcut);setShortcut(null);}}>Forget shortcut</button>}
      {state.url && <p style={{overflowWrap:"anywhere"}}>{state.launch ?
        <a href={state.url} target="_blank" rel="noopener noreferrer">{state.url}</a> : state.url}</p>}
      {!!state.results?.length && <ol>{state.results.map(item => <li key={item}>{item}</li>)}</ol>}
    </div>}
  </section>;
}

createRoot(document.getElementById("root")).render(<App />);
