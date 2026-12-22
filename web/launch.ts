// Pure routing shared by the web client and the local MCP host.
export const apps = [
  ["Google Classroom", "https://classroom.google.com/", "classroom"],
  ["Classroom to-do", "https://classroom.google.com/u/0/a/not-turned-in/all", "classroom assignments", "google classroom assignments", "google classroom to-do"],
  ["Gmail", "https://mail.google.com/", "google mail"],
  ["Google Drive", "https://drive.google.com/", "drive"],
  ["Google Docs", "https://docs.google.com/document/", "docs"],
  ["Google Sheets", "https://docs.google.com/spreadsheets/", "sheets"],
  ["Google Slides", "https://docs.google.com/presentation/", "slides"],
  ["Google Calendar", "https://calendar.google.com/", "calendar"],
  ["Google Meet", "https://meet.google.com/", "meet"],
  ["Google Maps", "https://maps.google.com/", "maps"],
  ["Google Translate", "https://translate.google.com/", "translate"],
  ["Google Scholar", "https://scholar.google.com/", "scholar"],
  ["GitHub", "https://github.com/"],
  ["Stack Overflow", "https://stackoverflow.com/"],
  ["Khan Academy", "https://www.khanacademy.org/"],
  ["ChatGPT", "https://chatgpt.com/"],
  ["Microsoft Teams", "https://teams.microsoft.com/", "teams"],
  ["Outlook", "https://outlook.live.com/"],
  ["OneDrive", "https://onedrive.live.com/"],
  ["Notion", "https://www.notion.so/"],
  ["Canva", "https://www.canva.com/"],
] as const;

export function launchTarget(instruction: string) {
  const text = instruction.trim().toLowerCase().replace(/\s+/g," ").replace(/[.?!]+$/,"");
  const target = text.match(/^(?:(?:can|could|would) you )?(?:please )?(?:open|launch|visit|go to|navigate to|take me to|show me) (.+?)(?: please| in (?:a )?new tab)?$/)?.[1];
  if (!target) return;
  for (const [name,url,...aliases] of apps) {
    if ([name.toLowerCase(),...aliases].includes(target)) return {name,url};
  }
  // A literal hostname authorizes only the HTTPS homepage. Never resolve or fetch it on the server.
  const domain = target.match(/^(?:https:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})\/?$/)?.[1];
  if (!domain || domain.length > 253 || /\.(local|localhost|internal|lan|home|onion)$/.test(domain)) return;
  return {name:domain,url:"https://"+domain+"/"};
}

export function mentionsApp(text:string) {
  return apps.some(([name,,...aliases])=>[name,...aliases].some(alias=>
    new RegExp("\\b"+alias+"\\b","i").test(text)));
}

export function isCourseName(name:unknown): name is string {
  return typeof name === "string" && name.length <= 100 && /[\p{L}\p{N}]/u.test(name) &&
    /^[\p{L}\p{M}\p{N} .&()+_#,'’:/–—-]+$/u.test(name) && !name.includes("://");
}

export function requestedCourse(instruction:string, inClassroom = false) {
  const text = instruction.trim().replace(/\s+/g," ").replace(/[.?!]+$/,"")
    .replace(/^(?:(?:can|could|would) you )?(?:please )?/i,"").replace(/ please$/i,"");
  // Leave launches, ordinary URL navigation and the to-do shortcut to their own tools.
  if (launchTarget(text) || /^(?:open|go to|visit) (?:my )?(?:google )?classroom$/i.test(text)) return;
  const action = /^(?:open|launch|view|show(?: me)?|find|check(?: for)?|search for|go to|take me to) /i;
  const site = /^(?:my )?(?:google )?classroom(?:,? (?:and )?(?:then )?)?/i;
  let target = text;
  if (action.test(text) && /^(?:my )?(?:google )?classroom\b/i.test(text.replace(action,""))) {
    target = text.replace(action,"").replace(site,"").replace(action,"");
  } else if (action.test(text) && / (?:in|on|inside|from) (?:my )?(?:google )?classroom$/i.test(text)) {
    target = text.replace(action,"").replace(/ (?:in|on|inside|from) (?:my )?(?:google )?classroom$/i,"");
  } else if (action.test(text) && /(?:^(?:my |the )?(?:class|course) | (?:class|classroom|course)$)/i.test(text.replace(action,""))) {
    target = text.replace(action,"");
  } else if (inClassroom && !/^(?:search |open (?:google|youtube|wikipedia|mdn)$)/i.test(text)) {
    // Short follow-ups such as "Open DSE" work from the Classroom side panel.
    target = text.replace(action,"");
  } else return;
  const name = target.replace(/ and (?:open|view) it$/i,"")
    .replace(/^(?:my |the )?(?:(?:class|course) (?:called |named )?)?/i,"")
    .replace(/ (?:class|classroom|course)$/i,"")
    .replace(/^["“‘'](.+)["”’']$/,"$1").trim();
  return isCourseName(name) ? name : undefined;
}
