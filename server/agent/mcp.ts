import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import { launchTarget } from "../../web/launch.ts";
import { planSchema, type Plan } from "./planner.ts";

const launchResult = z.object({name:z.string(),url:z.string().url()}).strict();
const browserResult = z.object({title:z.string(),url:z.string().url(),results:z.array(z.string()).max(5)}).strict();
type Result = {title:string;url:string;results:string[]};

function output(value: unknown) {
  return {content:[{type:"text" as const,text:JSON.stringify(value)}]};
}

// Each run owns its connections and browser capability. Nothing listens on a new port.
async function invoke(server:McpServer, name:string, args:Record<string,unknown>, signal:AbortSignal) {
  const client = new Client({name:"taskpilot",version:"1.0.0"});
  const [local,remote] = InMemoryTransport.createLinkedPair();
  try {
    signal.throwIfAborted();
    await server.connect(remote);
    await client.connect(local);
    const {tools} = await client.listTools();
    if (!tools.some(tool=>tool.name===name && tool.inputSchema.type==="object"))
      throw new Error("The requested MCP capability is unavailable.");
    signal.throwIfAborted();
    const result = await client.callTool({name,arguments:args},undefined,{signal,timeout:85000});
    signal.throwIfAborted();
    const block = result.content[0];
    if (result.isError || block?.type !== "text") throw new Error("The local MCP tool could not complete the request.");
    return JSON.parse(block.text);
  } finally {
    await Promise.allSettled([client.close(),server.close()]);
  }
}

export async function resolveLaunch(instruction:string, signal:AbortSignal) {
  const expected = launchTarget(instruction);
  if (!expected) throw new Error("Specify an app or a public website domain.");
  const directory = new McpServer({name:"taskpilot-apps",version:"1.0.0"});
  directory.registerTool("resolve_homepage",{
    description:"Resolve a requested app or explicit HTTPS hostname without accessing private data.",
    inputSchema:{instruction:z.string().max(500)}
  },({instruction})=>output(launchTarget(instruction)));
  const result = launchResult.parse(await invoke(directory,"resolve_homepage",{instruction},signal));
  if (result.url !== expected.url || result.name !== expected.name) throw new Error("Destination changed.");
  return result;
}

export async function runBrowserTool(plan:Plan, signal:AbortSignal, execute:(plan:Plan)=>Promise<Result>) {
  const server = new McpServer({name:"taskpilot-browser",version:"1.0.0"});
  let failure:unknown;
  for (const action of ["open","search","follow","play"] as const) {
    server.registerTool("browser_"+action,{
      description:"Run the authorized public browser operation "+action,
      inputSchema:{plan:planSchema}
    },async input=>{
      const candidate = planSchema.parse(input.plan);
      if (candidate.action !== action || action !== plan.action ||
          JSON.stringify(candidate) !== JSON.stringify(planSchema.parse(plan))) throw new Error("Unexpected browser operation.");
      try {
        signal.throwIfAborted();
        return output(await execute(candidate));
      } catch (error) {
        failure = error;
        throw error;
      }
    });
  }
  try {
    return browserResult.parse(await invoke(server,"browser_"+plan.action,{plan},signal));
  } catch (error) {
    throw failure ?? error;
  }
}
