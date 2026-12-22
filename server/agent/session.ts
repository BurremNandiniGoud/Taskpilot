import { chromium, type Browser } from "playwright";
import type { Socket } from "socket.io";
import { browse } from "./browser.ts";
import { planRequest } from "./planner.ts";
import { launchTarget, mentionsApp } from "../../web/launch.ts";
import { resolveLaunch, runBrowserTool } from "./mcp.ts";
import { windowsApp } from "./windows.ts";

export function attachAgent(socket: Socket) {
  let active: AbortController | undefined;
  let browser: Browser | undefined;
  const close = () => {
    active?.abort();
    active = undefined;
    void browser?.close().catch(()=>{});
    browser = undefined;
  };
  let desktop: AbortController | undefined;
  let choices: string[] = [];
  socket.on("disconnect", () => { desktop?.abort(); close(); });
  socket.on("apps:lookup", async (name:unknown, reply) => {
    if (typeof reply !== "function") return;
    if (desktop) return reply({error:"A Windows request is already active."});
    desktop = new AbortController();
    choices = [];
    try {
      const {matches} = await windowsApp(name,"find",desktop.signal);
      choices = matches;
      reply({matches});
    } catch { reply({error:"Windows app lookup is unavailable."}); }
    finally { desktop = undefined; }
  });
  socket.on("apps:open", async (name:unknown, reply) => {
    if (typeof reply !== "function") return;
    if (desktop || typeof name !== "string" || !choices.includes(name))
      return reply({error:"Look up this app again before launching."});
    choices = [];
    desktop = new AbortController();
    try {
      const result = await windowsApp(name,"launch",desktop.signal);
      reply({requested:result.requested});
    } catch { reply({error:"Windows could not verify or launch that app. Try opening it from Start."}); }
    finally { desktop = undefined; }
  });
  socket.on("agent:stop", () => {
    close();
    socket.emit("agent:update", {status:"Stopped", message:"Session ended."});
  });
  socket.on("agent:start", async (instruction: unknown) => {
    if (active || typeof instruction !== "string" || !instruction.trim() || instruction.length > 500) return;
    close();
    const run = new AbortController();
    active = run;
    const signal = run.signal;
    const progress = (message:string) => {
      signal.throwIfAborted();
      socket.emit("agent:update", {status:"Running",message});
    };
    const timer = setTimeout(() => {
      if (active !== run) return;
      close();
      socket.emit("agent:update", {status:"Stopped",message:"Time limit reached."});
    }, 90000);
    try {
      if (launchTarget(instruction)) {
        progress("Checking the requested destination with the local MCP directory");
        const destination = await resolveLaunch(instruction,signal);
        signal.throwIfAborted();
        socket.emit("agent:update",{status:"Destination",message:destination.name,url:destination.url});
        return;
      }
      if (mentionsApp(instruction) && !/\b(search|play)\b/i.test(instruction))
        throw new Error("I can open the app but cannot read or change private account data. Try Open Google Classroom or Open Classroom assignments.");
      progress("Checking the requested site and action");
      const plan = await planRequest(instruction,signal);
      progress("Starting an isolated Chromium session");
      const instance = await chromium.launch({headless:false});
      if (signal.aborted) return await instance.close();
      browser = instance;
      const page = await instance.newPage({serviceWorkers:"block",acceptDownloads:false});
      progress("Running the local MCP browser tool · " + plan.action);
      const result = await runBrowserTool(plan,signal,authorized=>browse(page,authorized,signal,progress));
      signal.throwIfAborted();
      socket.emit("agent:update", {status:"Verified",message:result.title,...result});
    } catch (error) {
      if (!signal.aborted) {
        const message = error instanceof Error && error.name === "Error" &&
          !error.message.includes("\n") && !error.message.includes("://") && error.message.length < 160
          ? error.message : "Could not complete this step. Check Chromium, site access and the local Gemini connection.";
        socket.emit("agent:update", {status:"Stopped",message});
        close();
      }
    } finally {
      clearTimeout(timer);
      if (active === run) active = undefined;
    }
  });
}
