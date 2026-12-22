import test from "node:test";
import assert from "node:assert/strict";
import { resolveLaunch, runBrowserTool } from "../server/agent/mcp.ts";
import { launchTarget } from "../web/launch.ts";
import { parsePlan } from "../server/agent/planner.ts";

test("MCP directory resolves Classroom and explicit domains locally",async()=>{
  const signal = new AbortController().signal;
  for (const command of ["Open google classroom","please launch Classroom","Go to Google Classroom in a new tab"]) {
    const result = await resolveLaunch(command,signal);
    assert.equal(result.url,"https://classroom.google.com/");
  }
  assert.equal((await resolveLaunch("Open example.org",signal)).url,"https://example.org/");
  assert.equal(launchTarget("Open Google Drive")?.url,"https://drive.google.com/");
  assert.throws(()=>parsePlan({action:"open",site:"google"},"Open Google Classroom"));
});

test("directory rejects private-data actions, credentials, local addresses and scripts",()=>{
  for (const input of ["Open Gmail and send a message","Open javascript:alert(1)",
    "Open https://user@example.org","open 127.0.0.1","open localhost","open example.org/delete",
    "open file:///private","Open Classroom and read my grades"])
    assert.equal(launchTarget(input),undefined);
});

test("MCP browser invokes only the selected operation and propagates cancellation",async()=>{
  const controller = new AbortController();
  for (const action of ["open","search","follow","play"] as const) {
    const plan = action==="open" ? {action,site:"youtube" as const} :
      action==="search" ? {action,site:"youtube" as const,query:"Python"} :
      {action,site:"youtube" as const,query:"Python",selection:"closest" as const};
    const result = await runBrowserTool(plan,controller.signal,async selected=>{
      assert.equal(selected.action,action);
      return {title:"Python",url:"https://www.youtube.com/",results:[]};
    });
    assert.equal(result.title,"Python");
  }
  controller.abort();
  await assert.rejects(runBrowserTool({action:"open",site:"youtube"},controller.signal,async()=>assert.fail()),/abort/i);
});
