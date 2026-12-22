import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { z } from "zod";

const execute = promisify(execFile);
const query = z.string().trim().regex(/^[\p{L}\p{N}][\p{L}\p{N} .&()+_-]{0,79}$/u);
const aliases = new Map([
  ["vs code","Visual Studio Code"],["vscode","Visual Studio Code"],
  ["explorer","File Explorer"],["calc","Calculator"],["edge","Microsoft Edge"],
  ["chrome","Google Chrome"]
]);

// Only the fixed program is interpreted. The requested display name is data.
// Re-read the Start menu on approval and resolve a single installed identifier.
const program = [
  '$ErrorActionPreference = "Stop"',
  '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)',
  '$name = $env:TASKPILOT_APP_NAME',
  '$apps = @(Get-StartApps)',
  '$exact = @($apps | Where-Object { $_.Name -eq $name })',
  'if ($env:TASKPILOT_APP_ACTION -eq "find") {',
  '  $found = if ($exact.Count) { $exact } else { $apps | Where-Object { $_.Name.IndexOf($name, [StringComparison]::OrdinalIgnoreCase) -ge 0 } }',
  '  ConvertTo-Json -Compress -InputObject @($found | Select-Object -ExpandProperty Name -Unique -First 8)',
  '  exit',
  '}',
  'if ($exact.Count -ne 1) { throw "No unique application" }',
  '$app = $exact[0]',
  'if ($app.AppID -notmatch "^[a-zA-Z0-9_.!-]+$") { throw "Unsupported app identifier" }',
  '$shell = New-Object -ComObject Shell.Application',
  '$entry = $shell.NameSpace("shell:AppsFolder").ParseName($app.AppID)',
  'if (!$entry -or $entry.Name -ne $app.Name) { throw "Application changed" }',
  'Add-Type -AssemblyName System.Windows.Forms',
  '$decision = [System.Windows.Forms.MessageBox]::Show(("Open " + $app.Name + " on this computer?"), "TaskPilot", "YesNo", "Question", "Button2", "DefaultDesktopOnly")',
  'if ($decision -ne "Yes") { Write-Output "cancelled"; exit }',
  '$entry.InvokeVerb()',
  'Write-Output "requested"'
].join("\n");

export function installedName(value:unknown) {
  const name = query.parse(value);
  return aliases.get(name.toLowerCase()) ?? name;
}

export async function windowsApp(value:unknown, action:"find"|"launch", signal:AbortSignal) {
  const name = installedName(value);
  if (process.platform !== "win32" || !process.env.SystemRoot) return {matches:[]};
  const env:NodeJS.ProcessEnv = { TASKPILOT_APP_NAME:name, TASKPILOT_APP_ACTION:action };
  for (const key of ["SystemRoot","WINDIR","USERPROFILE","LOCALAPPDATA","APPDATA","TEMP","TMP","PATH","ProgramFiles","ProgramData","SystemDrive"])
    if (process.env[key]) env[key] = process.env[key];
  const {stdout} = await execute(join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe"),
    ["-NoProfile","-NonInteractive","-Command",program],
    {env,windowsHide:true,timeout:action==="find"?12000:60000,signal,encoding:"utf8"});
  if (action==="find") return {matches:z.array(z.string()).parse(JSON.parse(stdout)).filter(s=>query.safeParse(s).success)};
  return {matches:[],requested:stdout.trim()==="requested"};
}
