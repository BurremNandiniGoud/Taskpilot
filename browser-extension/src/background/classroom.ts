const home = "https://classroom.google.com/";
const homePath = /^\/(?:u\/\d+\/)?(?:h(?:\/st)?)?\/?$/;

export function isClassroomHome(value: string) {
  try {
    const url = new URL(value);
    return url.origin + "/" === home && !url.username && !url.password && homePath.test(url.pathname);
  } catch {
    return false;
  }
}

// Serialized into an isolated world. Check the exact URL validated by the
// worker in case Classroom switched accounts between observation and injection.
export function inspectCourses(course: string, choose: boolean, expectedUrl: string) {
  if (location.origin !== "https://classroom.google.com" || location.href !== expectedUrl)
    return {state:"waiting"};

  const words = (s:string): string[] => s.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const significant = (tokens:string[]) => tokens.filter(t=>!["and","of","the"].includes(t));
  const query = words(course);
  const key = query.join(" ");
  const initials = significant(query).map(t=>t[0]).join("");
  function matchScore(value:string) {
    if (!key) return 0;
    // Separators in course codes are word boundaries, e.g. CS306L_CN_Fall2026.
    const tokens = words(value);
    if ((" "+tokens.join(" ")+" ").includes(" "+key+" ")) return 2;
    // Use initials in either direction only when no literal name or code matches.
    if (/^[a-z]{2,5}$/.test(initials) && tokens.includes(initials)) return 1;
    if (/^[a-z]{2,5}$/.test(key)) {
      const terms = significant(tokens);
      if (terms.some((_,i)=>terms.slice(i,i+key.length).map(t=>t[0]).join("") === key)) return 1;
    }
    return 0;
  }
  const all = new Map<string,{url:string; title:string; score:number}>();
  const account = location.pathname.match(/^\/u\/\d+/)?.[0] || "";
  const links = document.querySelectorAll<HTMLElement>(
    'a[href],[role=link][href],[role=link][data-href],[role=link][data-url]'
  );
  for (const a of links) {
    if (a.closest('[aria-hidden="true"],[hidden],dialog[data-taskpilot-courses]') ||
        getComputedStyle(a).visibility !== "visible") continue;
    let url: URL;
    const href = a.getAttribute("href") || a.dataset.href || a.dataset.url;
    if (!href) continue;
    try { url = new URL(href,document.baseURI); } catch { continue; }
    const id = url.pathname.match(/^\/(?:u\/\d+\/)?c\/([\w=-]+)\/?$/)?.[1];
    if (url.origin !== location.origin || !id || url.username || url.password) continue;
    const prefix = url.pathname.match(/^\/u\/\d+/)?.[0] || account;
    if (account && prefix !== account) continue;
    if (!a.getClientRects().length && !a.querySelector("span,div")?.getClientRects().length) continue;
    const labelledBy = (a.getAttribute("aria-labelledby") || "").split(/\s+/)
      .map(ref=>ref && document.getElementById(ref)?.textContent).filter(Boolean).join(" ");
    const labels = [a.innerText, labelledBy, a.getAttribute("aria-label"), a.title,
      a.querySelector("[title]")?.getAttribute("title"), a.closest("h1,h2,h3,[role=heading]")?.textContent];
    for (const raw of labels) {
      const title = raw?.trim().replace(/\s+/g," ").slice(0,160);
      if (!title) continue;
      const score = matchScore(title);
      const old = all.get(id);
      if (!old || score > old.score)
        all.set(id,{score,url:location.origin+prefix+"/c/"+id,title});
    }
  }
  const best = Math.max(0,...[...all.values()].map(item=>item.score));
  const matches = new Map([...all].filter(([,item])=>best > 0 && item.score === best));
  const options = [...(matches.size ? matches : all).values()];
  const signature = [...matches.keys()].sort().join(",");
  if (!choose || matches.size === 1 || !options.length)
    return {state:"observed", signature, count:all.size, url:matches.size === 1 ? options[0]?.url : undefined};
  document.querySelector("dialog[data-taskpilot-courses]")?.remove();
  const dialog = document.createElement("dialog");
  dialog.dataset.taskpilotCourses = "true";
  const heading = document.createElement("h2");
  heading.textContent = course === "*" ? "Choose a Classroom course" : matches.size ? "TaskPilot found several classes. Choose one" :
    "No clear match. Choose a visible class";
  dialog.append(heading);
  for (const option of options) {
    const link = document.createElement("a");
    link.href = option.url;
    link.textContent = option.title;
    link.style.cssText = "display:block;padding:12px;color:#174ea6";
    dialog.append(link);
  }
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel";
  cancel.onclick = ()=>dialog.close();
  dialog.onclose = ()=>dialog.remove();
  dialog.append(cancel);
  document.body.append(dialog);
  dialog.showModal();
  return {state:"choose",choices:options.map(o=>o.url)};
}

export type CourseStatus = {course:string; steps:string[]; busy:boolean; tabId?:number; choices?:string[]};
const running = new Map<number,AbortController>();

export function stopCourse(windowId:number) {
  running.get(windowId)?.abort();
}

export async function openCourse(course:string, windowId:number) {
  if (running.has(windowId)) return {error:"A course lookup is already running in this window."};
  const run = new AbortController();
  running.set(windowId,run);
  const state:CourseStatus = {course,steps:[],busy:true};
  async function report(message:string) {
    if (state.steps.at(-1) === message && state.busy) return;
    state.steps.push(message);
    await chrome.storage.session.set({["course."+windowId]:state});
  }
  try {
    await report("Looking for a signed-in Classroom tab");
    const result = await navigateCourse(course,windowId,state,run.signal,report);
    state.busy = false;
    await report(result.error || result.message || "Finished");
    return result;
  } catch {
    state.busy = false;
    const error = run.signal.aborted ? "Course lookup cancelled." :
      "Could not inspect Classroom. Check the tab and extension site access, then retry.";
    await report(error);
    return {error};
  } finally {
    running.delete(windowId);
  }
}

async function navigateCourse(course:string, windowId:number, state:CourseStatus, signal:AbortSignal,
  report:(message:string)=>Promise<void>):Promise<{message?:string;error?:string;opened?:boolean}> {
  const tabs = await chrome.tabs.query({windowId,url:home+"*"});
  const recent = tabs.sort((a,b)=>(b.lastAccessed ?? 0)-(a.lastAccessed ?? 0));
  const preferred = recent.find(t=>t.active) ?? recent.find(t=>t.url && isClassroomHome(t.url)) ?? recent[0];
  const source = new URL(preferred?.url || home);
  const account = source.pathname.match(/^\/u\/\d+/)?.[0] || "";
  const existing = preferred?.url && isClassroomHome(preferred.url) ? preferred : undefined;
  signal.throwIfAborted();
  const tab = existing ?? await chrome.tabs.create({windowId,url:"about:blank",active:true});
  if (!tab.id) throw new Error("Missing tab");
  const tabId = state.tabId = tab.id;
  signal.throwIfAborted();
  if (existing) await chrome.tabs.update(tabId,{active:true});
  else {
    // Panel initialization can leave the newly created tab unloaded for a moment.
    for (let i=0;i<12;i++) {
      const blank = await chrome.tabs.get(tabId);
      if (blank.status==="complete") break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    signal.throwIfAborted();
    const blank = await chrome.tabs.get(tabId);
    if (blank.url && blank.url!=="about:blank") return {error:"The new tab changed before navigation."};
    await chrome.tabs.update(tabId,{url:account ? home.slice(0,-1)+account+"/h" : home});
  }
  await report("Waiting for Classroom to load");
  const inspect = async (choose:boolean, expectedUrl:string) => {
    signal.throwIfAborted();
    return (await chrome.scripting.executeScript({
      target:{tabId},func:inspectCourses,args:[course,choose,expectedUrl]
    }))[0]?.result;
  };
  let previous = "";
  let stable = 0;
  let onHome = false;
  let scans = 0;
  let signedOut = false;
  for (let i=0; i<180; i++) {
    await new Promise(resolve=>setTimeout(resolve,500));
    signal.throwIfAborted();
    const current = await chrome.tabs.get(tabId);
    if (!current.url || current.url === "about:blank") continue;
    if (new URL(current.url).origin === "https://accounts.google.com") {
      signedOut = true;
      await report("Sign in to Google in this tab. I’ll resume when Classroom opens.");
      continue;
    }
    if (!current.url.startsWith(home)) return {error:"Classroom redirected. Check the new tab."};
    signedOut = false;
    if (!isClassroomHome(current.url)) return {error:"The tab left the class list. Return to Classroom home and retry."};
    if (current.status !== "complete" && i<4) continue;
    let view;
    try { view = await inspect(false,current.url); }
    catch (error) {
      if ((await chrome.tabs.get(tabId)).status === "loading") continue;
      throw error;
    }
    if (!view || view.state !== "observed") continue;
    onHome = true;
    scans++;
    await report(course === "*" ? "Found "+view.count+" visible classes" : "Checking "+view.count+" visible classes for “"+course+"”");
    if (!view.signature) {
      stable = 0;
      previous = "";
      if (scans >= (course === "*" ? 3 : 12) && view.count) {
        const selection = await inspect(true,current.url);
        if (selection?.state === "choose") {
          state.choices = selection.choices;
          return {message:"Choose your class in the Classroom tab."};
        }
      }
      if (scans >= 40) break;
      continue;
    }
    stable = view.signature === previous ? stable+1 : 0;
    previous = view.signature;
    if (stable < 2) continue;
    const final = await inspect(true,current.url);
    if (final?.state === "choose") {
      state.choices = final.choices;
      return {message:"Choose your class in the Classroom tab."};
    }
    if (!final?.url || final.signature !== previous || (await chrome.tabs.get(tabId)).url !== current.url) continue;
    await report("Opening the matching class and checking its address");
    signal.throwIfAborted();
    await chrome.tabs.update(tabId,{url:final.url});
    for (let attempt=0; attempt<30; attempt++) {
      await new Promise(resolve=>setTimeout(resolve,500));
      signal.throwIfAborted();
      const loaded = await chrome.tabs.get(tabId);
      if (loaded.status === "complete" && loaded.url?.startsWith(home) &&
          new URL(loaded.url).pathname.match(/^\/(?:u\/\d+\/)?c\/([\w=-]+)\/?$/)?.[1] === previous)
        return {opened:true,message:"Opened the matching class in Classroom."};
    }
    return {error:"The class link opened but its destination could not be verified."};
  }
  return {error:signedOut ? "Finish signing in and retry." : onHome ?
    "No course links were visible. Check the Google account and Classroom home page." :
    "Classroom did not reach the class list. Sign in and retry."};
}
