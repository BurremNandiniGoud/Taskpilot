import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CourseStatus } from "../background/classroom";
import { launchTarget, requestedCourse } from "../../../web/launch.ts";
import { publicAddress } from "../../../web/open-command.ts";
import { VoiceInput } from "./voice-input";
import { browserStatusKey, tabCommand, type BrowserStatus } from "../shared/browser-command";
import { openLivePanel, panelRequestKey } from "../shared/live-panel";
import { youtubeAccess, youtubeHost } from "../shared/youtube";

export function Assistant({booking, compact}:{booking:ReactNode; compact:boolean}) {
  const [windowId,setWindowId] = useState<number>();
  const [host,setHost] = useState("");
  const [status,setStatus] = useState<CourseStatus>();
  const current = useRef<CourseStatus | undefined>(undefined);
  const [text,setText] = useState("");
  const [dictating,setDictating] = useState(false);
  const [browser,setBrowser] = useState<BrowserStatus>();
  const [note,setNote] = useState("");
  const [panelError,setPanelError] = useState("");
  const [movies,setMovies] = useState(compact);
  const [chosen,setChosen] = useState(false);
  useEffect(()=>{
    void chrome.windows.getCurrent().then(w=>setWindowId(w.id));
  },[]);
  useEffect(()=>{
    if (windowId===undefined) return;
    const key="course."+windowId;
    const panelKey = panelRequestKey(windowId);
    const browserKey = browserStatusKey(windowId);
    function showPanel(view: unknown) {
      // Only the side panel may consume a request, even if the popup is still open.
      if (compact || (view !== "booking" && view !== "assistant")) return;
      setMovies(view === "booking");
      void chrome.storage.session.remove(panelKey);
    }
    const refresh=async()=>{
      const [tab] = await chrome.tabs.query({windowId,active:true});
      setHost(tab?.url?.startsWith("http") ? new URL(tab.url).hostname : "Browser tab");
      const status = current.current;
      if (status?.choices && tab?.id === status.tabId && tab?.status === "complete" && tab.url &&
          status.choices.includes(tab.url.split(/[?#]/)[0])) setChosen(true);
    };
    const update=(changes:Record<string,chrome.storage.StorageChange>,area:string)=>{
      if (area === "session" && changes[panelKey]) showPanel(changes[panelKey].newValue);
      if (area === "session" && changes[browserKey]) {
        setBrowser(changes[browserKey].newValue as BrowserStatus);
        setNote("");
      }
      if (area==="session" && changes[key]) {
        setChosen(false);
        current.current = changes[key].newValue as CourseStatus;
        setStatus(current.current);
        if (!compact) setMovies(false);
        setBrowser(undefined);
        setNote("");
      }
    };
    void chrome.storage.session.get([key, panelKey, browserKey]).then(data=>{
      showPanel(data[panelKey]);
      setBrowser(data[browserKey] as BrowserStatus);
      current.current = data[key] as CourseStatus;
      setStatus(current.current);
      void refresh();
    });
    chrome.storage.onChanged.addListener(update);
    chrome.tabs.onActivated.addListener(refresh);
    chrome.tabs.onUpdated.addListener(refresh);
    return ()=>{
      chrome.storage.onChanged.removeListener(update);
      chrome.tabs.onActivated.removeListener(refresh);
      chrome.tabs.onUpdated.removeListener(refresh);
    };
  },[windowId,compact]);

  const busy = !!status?.busy || !!browser?.busy;
  function stopBrowser() {
    if (browser?.busy) void chrome.runtime.sendMessage({type:"STOP_BROWSER",windowId});
  }
  async function run(value:string, resumeTabId?:number) {
    if (windowId===undefined || busy || dictating) return;
    setNote("");
    try {
      if (resumeTabId !== undefined && !await chrome.permissions.request(youtubeAccess)) return;
      const command = tabCommand(value, youtubeHost(host));
      const course = command ? undefined : /^(?:show|list)(?: my)? classes$/i.test(value) ? "*" :
        requestedCourse(value,host === "classroom.google.com");
      if (course) {
        const response = await chrome.runtime.sendMessage({type:"OPEN_COURSE",course,windowId});
        if (response?.error) setNote(response.error);
        return;
      }
      const name = value.replace(/^(?:open|visit|go to)\s+/i,"");
      if (!command && !launchTarget(value) && !publicAddress(name)) {
        setNote("Try “Open Gmail”, “Open CN class” or “Open YouTube and play Python tutorials”.");
        return;
      }
      const response = await chrome.runtime.sendMessage({type:"RUN_BROWSER",instruction:value,windowId,resumeTabId});
      if (!response?.ok) setNote(response?.error || "Could not start the browser task.");
    } catch {
      setNote("The browser could not complete this action. Check extension permissions.");
    }
  }
  return <main className={compact ? "app compact" : "app panel"}>
    <header className="header">
      <div><span className="brand-mark" aria-hidden="true">T</span><h1>TaskPilot</h1></div>
      <div className="button-row">
        {compact && <button className="icon-button" disabled={windowId===undefined} onClick={()=>{
          setPanelError("");
          void openLivePanel(movies ? "booking" : "assistant",windowId)
            .catch(()=>setPanelError("Could not open the side panel. Reload TaskPilot and try again."));
        }}>Live panel</button>}
        <button className="icon-button" title="Open settings" onClick={()=>void chrome.runtime.openOptionsPage()}>Settings</button>
      </div>
    </header>
    <nav className="panel-switch" aria-label="Task type">
      <button aria-pressed={movies} onClick={()=>{stopBrowser();setMovies(true);}}>Movie booking</button>
      <button aria-pressed={!movies} onClick={()=>setMovies(false)}>Browser agent</button>
    </nav>
    {panelError && <p className="error" role="alert">{panelError}</p>}
    {movies ? <><p className="mode-hint">Visible, user-approved booking assistance</p>{booking}</> : <section className="agent-panel">
      <p className="mode-hint">Active tab · <span>{host || "Browser tab"}</span></p>
      {browser && !note && <section className="card browser-progress" role="status">
        <div className="eyebrow">{browser.busy ? "IN PROGRESS" : "LAST BROWSER TASK"}</div>
        <h2>{browser.instruction}</h2>
        <p className="step">{browser.message}</p>
        {!compact && browser.permissionTabId !== undefined &&
          <button className="secondary" disabled={busy || dictating}
            onClick={()=>void run(browser.instruction,browser.permissionTabId)}>Allow YouTube and continue</button>}
        {browser.busy && <button className="secondary" onClick={stopBrowser}>Stop YouTube lookup</button>}
      </section>}
      <section className="card">
        <form onSubmit={e=>{e.preventDefault();void run(text.trim());}}>
          <label htmlFor="agent-goal">Browser instruction</label>
          <textarea id="agent-goal" value={text} maxLength={500} rows={3} placeholder="Open YouTube and play Python tutorials"
            readOnly={dictating || busy} onChange={e=>{setText(e.target.value);setNote("");}}/>
          <VoiceInput targetId="agent-goal" field="command" onChange={setText} disabled={busy} onListeningChange={setDictating} />
          <button className="primary" disabled={dictating || !text.trim() || busy || windowId===undefined}>Run</button>
        </form>
        <div className="quick-actions">
          {["Open YouTube","Open Classroom","Show my classes","Open CN class","Open Classroom assignments"].map(action=>
            <button key={action} disabled={dictating || busy || windowId===undefined} onClick={()=>{setText(action);void run(action);}}>{action}</button>)}
        </div>
      </section>
      {note && <p className="card" role="status">{note}</p>}
      {status && <section className="card" aria-live="polite">
        <div className="eyebrow">{status.busy ? "IN PROGRESS" : "LAST LOOKUP"}</div>
        <h2>{status.course === "*" ? "My classes" : status.course}</h2>
        <ol>{status.steps.map((step,i)=><li key={i}>{step}</li>)}</ol>
        {status.busy ? <button onClick={()=>void chrome.runtime.sendMessage({type:"STOP_COURSE",windowId})}>Stop lookup</button> :
          <button disabled={dictating || busy} onClick={()=>void run(status.course === "*" ? "Show my classes" : "Open "+status.course+" class")}>Check again</button>}
        {chosen && <p>Opened your selected class.</p>}
      </section>}
      <p className="fine-print">Open a website, search YouTube, Google, Wikipedia or MDN, or find a Classroom course by name or code.</p>
    </section>}
  </main>;
}
