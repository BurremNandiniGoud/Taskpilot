# TaskPilot | Complete interview guide

**From a first browser click to verified automation**

Engineering study edition · 16 December 2026 · Manifest V3 version 0.3.9

> **The central interview answer**  
> TaskPilot turns a request into a series of limited browser operations. The interesting engineering question is how the program knows whether the previous step actually worked. Follow one request through parsing, approval, observation, action and verification. End by identifying the evidence it still lacks.

**Read by goal**

| Time available | Route through this guide |
| --- | --- |
| Ten minutes | Read 01, the résumé verdicts in 17 and the final revision sheet. Say the short pitch aloud. |
| One hour | Add the architecture in 03, the traces in 04, the state machine in 07 and the three algorithms in 09. Rehearse one failure. |
| One day | Work through the chapters in order. Predict the next state before reading each trace. Use the question bank without looking at the answers. |
| Preparing for backend and AI follow-ups | Spend extra time on 06, 09, 11–15 and the coding questions. Draw the extension and server as separate programs. |
| Defending team work | Use 16–18. Replace the contribution prompts only with work you can explain and support. |

**Evidence convention.** A file and symbol identify behavior in this working tree. “Observed” means a check ran in this environment. “Inference” identifies a plausible design benefit. “Proposal” describes work that could be done. “Unverified” means the available evidence cannot establish a claim. Unless a rationale is explicitly attributed to a comment or documentation, design reasons and alternative comparisons below are engineering inferences. Examples use synthetic inputs or repository test fixtures. They are not user records.

**Path convention.** Paths are relative to the repository. In tables and answers, `E/` expands to `browser-extension/src/` and `A/` to `server/agent/`. `TM` is `E/background/task-manager.ts`. Numbers after a file or symbol are working-tree line numbers. They can move after edits. The source atlas gives exact paths and entry points.

**Chapter navigation**

| Foundations and implementation | Engineering review and practice |
| --- | --- |
| [01 · Start with the problem](#ch-01) | [12 · The managed agent, MCP and Playwright](#ch-12) |
| [02 · Programming, browsers and the platform](#ch-02) | [13 · Storage, security, failure and recovery](#ch-13) |
| [03 · System architecture and selection of a route](#ch-03) | [14 · Computer science, trade-offs and scaling](#ch-14) |
| [04 · Four end-to-end walkthroughs](#ch-04) | [15 · Installation, tests, debugging and reproducibility](#ch-15) |
| [05 · React, dictation and Manifest V3](#ch-05) | [16 · Two-person team and contribution evidence](#ch-16) |
| [06 · Understanding requests and AI integration](#ch-06) | [17 · Résumé defense and corrected language](#ch-17) |
| [07 · The complete booking state machine](#ch-07) | [18 · Presenting the project aloud](#ch-18) |
| [08 · DOM automation from navigation to a seat button](#ch-08) | [19 · Repository and test atlas](#ch-19) |
| [09 · Seat selection, computer vision and verification](#ch-09) | [20 · Technology and dependency handbook](#ch-20) |
| [10 · Browser commands in the user's window](#ch-10) | [21 · 110 interview questions and 110 follow-ups](#ch-21) |
| [11 · Node.js, Express and Socket.IO in detail](#ch-11) | [22 · Whiteboard drills and revision sheet](#ch-22) |

<a id="ch-01"></a>

## 01 · Start with the problem

### What is TaskPilot?

Imagine asking a helper for two tickets. “Two tickets” says nothing about the city, film, day, language or price tier. Even a complete request leaves a second problem. The site can change while the helper is working. A show might sell out, a dialog might still be loading or the seat marked G5 might already be selected. TaskPilot asks for missing details, presents a summary and uses evidence from the current page to decide when to proceed or hand control back.

The primary product is an unpacked Chrome extension. It offers movie booking assistance on BookMyShow and a browser assistant. A separate local dashboard adds a relay, a managed Chromium browser and Windows application lookup. A user can dictate or type. A user still makes the final purchasing decision. The code provides no confirmation that a ticket was issued.

**Likely audiences, inferred from the interfaces** include people comparing movie shows, someone who prefers dictation, a student opening a course in an existing signed-in tab and a developer trying a public search in a fresh browser. There is no user study, adoption count, accessibility certification or measured time saving in this analysis.

| User goal | Implemented behavior | Where the claim ends |
| --- | --- | --- |
| Prepare a booking | Extract fields locally or with Gemini/OpenAI, ask for missing details, show a review | A valid summary can still misunderstand the user |
| Find a screening | Check city, title, version, date, time range and venue when specified | Depends on visible markup and supported routes |
| Choose seats | Rank adjacent DOM seats or analyze a consented canvas image with Gemini and local checks | Availability is a snapshot. Fees, checkout and payment remain with the user |
| Open or search a site | Resolve a supported command and open a tab, or run a constrained search through Playwright | Opening a tab is weaker evidence than verifying a destination |
| Open a class | Inspect visible Classroom links and resolve literal names, codes or initials | No assignment submission, account login automation or Google Classroom API integration |
| Find a video | Search, optionally choose a result and check playback progress | No proof of audio output or correctness of the video’s content |
| Open an installed app | Ask Windows for a match and obtain native confirmation | A launch request is the final observable event |
| Dictate | Convert English speech to editable text | Dictation still requires a deliberate submit or Run action |

The motivating benefit is fewer repetitive navigation steps while the user retains control over uncertain or consequential steps. That is an objective. Proving it would require comparing completion time, intervention rate and wrong-action rate against a manual baseline.

### Scope of the review

This edition follows the files on disk, including modified and untracked source, in a checkout based on `aa5b02d`. Rebuilding only that commit would omit parts of this guide. The inspection covered the extension, web client, server, demo, tests, manifests, build and type configurations, package graph, start script, existing documentation, generated package structure and available Git history. Private environment values, database records, browser profiles and the debug log were excluded. Package metadata identifies installed or resolved dependencies without treating every third-party implementation as application code.

| Evidence conflict | How to answer |
| --- | --- |
| `README.md` describes an older local booking prototype, database and “Retry Gemini” | Trace `server/index.ts`. Its current booking path is a Socket.IO relay. No active SQLite initialization or booking CRUD routes were found. A local file cannot prove a live storage path. |
| `docs/TaskPilot-Guide.html` and its companion PDF discuss proposed MCP integration | Read `A/mcp.ts`. The working tree contains real SDK v1 tools, with narrower authority than a general automation loop. |
| `docs/BROWSER_AGENT.md` describes model planning | `A/planner.ts:68` tries `explicitPlan` first. Some commands use zero model calls. |
| Default settings include Gold, a preferred range, nearest cinema and best match | Compare `TM:86–88`, `prepareBookingRequest` and `TM:1564–1608`. Missing critical fields are queried. The active listing algorithm chooses the earliest eligible visible time or pauses. |
| Multiple files share the same names as built scripts | Follow Vite entry points. `browser-extension/service-worker.js` is older code. The emitted worker comes from `E/background/service-worker.ts`. |

**Interview check.** If someone asks “Is it fully autonomous?”, describe the specific request, the approval boundary, one verified change and one condition that returns control to the user. That answer is testable.

<a id="ch-02"></a>

## 02 · Programming, browsers and the platform

### Start at the smallest unit

A **program** is a sequence of instructions. A **value** might be the text `"Gold"`, the number `2` or the boolean `true`. A **variable** gives a value a name. An **object** groups named values, an **array** holds an ordered list and a **function** transforms input or performs an effect. A **module** is a file that exports names for other modules to import. The TaskPilot worker imports functions that can both transform data and affect a real browser.

```ts
const request = { ticketCount: 2, seatCategory: "Gold" };
const amount = 320;
const subtotal = Math.round(amount * request.ticketCount * 100) / 100;
```

Line 1 constructs a small teaching example, a subset of `BookingRequest`. Line 2 supplies a synthetic unit price. Line 3 multiplies, rounds to two decimals and yields 640. The actual guard in `TM:1226–1240` also checks whether a price is known and whether a budget exists. A subtotal of 640 is insufficient evidence for an all-in bill of 640.

A **type** describes allowed values during development. A union such as `"gemini" | "openai"` restricts choices in TypeScript. A network response can still contain any bytes. A **runtime schema** checks data when the program executes. `E/shared/schemas.ts` uses Zod for this purpose. `null` often means a booking field is explicitly unknown. An optional property can instead be absent. Missing data determines which question appears next.

### What runs where?

**Chromium** is the open-source browser project. **Google Chrome** is a distributed browser built on that project with its own product packaging and services. **Blink** handles web content and layout in Chromium. **V8** executes JavaScript, also serving as the JS engine in Node. The surrounding runtime determines available APIs. An extension page has browser APIs and a DOM, Node has server and file APIs, and an extension worker has extension APIs without a page DOM. [Chromium project](https://www.chromium.org/chromium-projects/) · [V8](https://v8.dev/) · [Chrome process architecture](https://developer.chrome.com/blog/inside-browser-part1)

A process owns an address space. A thread executes work within a process. In a simplified Chromium model the browser process coordinates tabs and permissions, renderer processes run web content, and network and graphics services handle their specialized work. There is no reliable rule of one process per tab. A Playwright **browser context** is a session boundary for things such as cookies and storage. It is different from an OS process, a visible tab and an isolated JavaScript world. [Playwright isolation](https://playwright.dev/docs/browser-contexts)

### From HTML to a clickable seat

1. Navigation resolves a URL, obtains an HTTP response and starts parsing HTML. HTTPS adds TLS protection for the connection. A page can also receive data later.
2. The browser builds the **Document Object Model**, a tree of elements, text and attributes. CSS rules determine styles. JavaScript can insert a dialog long after the original HTML was parsed.
3. Layout determines sizes and positions in CSS pixels. Paint and rasterization produce pixels. Compositing combines layers for the screen. `getBoundingClientRect()` reports geometry relative to the viewport.
4. A DOM button can expose text, a role, `aria-selected` and an event target. A canvas can draw hundreds of seat icons inside a single element. The DOM may expose no child element named H15.
5. A click dispatches events to listeners. A site may update immediately, wait for a server reply or reject synthetic events. TaskPilot observes again. Loading completion alone never establishes which seat is selected.

See [Chrome rendering pipeline](https://developer.chrome.com/blog/inside-browser-part3) and [MDN on event trust](https://developer.mozilla.org/en-US/docs/Web/API/Event/isTrusted). In this project, compare `E/content/content.ts:321,546,624` with `E/content/canvas-pointer.ts:1`.

### Why Chromium is a defensible fit

| Option | Strength for this project | Cost or evidence limit |
| --- | --- | --- |
| Chrome or a compatible Chromium product | Matches the MV3 module worker, `chrome.sidePanel`, `chrome.scripting` and extension test setup | Product, permission and speech differences still require testing. Edge is mentioned in project docs and a test channel. |
| Playwright Chromium | Can automate a fresh browser and test an unpacked extension in a persistent test context | Needs a browser binary and additional resources. A test profile differs from the user's profile. |
| Firefox with Gecko | WebExtensions offers many similar concepts and Playwright can test ordinary pages | A port must adapt side-panel APIs, background lifecycle, permissions and extension tests. No Firefox build target was found. |
| WebKit / Safari | Relevant for cross-engine site behavior | Safari packaging and extension APIs would need separate work. No WebKit implementation was found. |
| Site-provided API | Structured data could avoid many selector and canvas assumptions | No authorized booking API client is visible here. Availability, access and commercial terms are unverified. |

The selection rationale is inferred from `browser-extension/manifest.json`, `A/session.ts` and Chromium-specific fixtures. There is no recorded benchmark proving one engine faster. [Playwright extension testing](https://playwright.dev/docs/chrome-extensions) · [WebKit project](https://webkit.org/)

### Execution contexts and lifetimes

| Context | Can directly inspect | Cannot safely assume |
| --- | --- | --- |
| Popup, side panel, options | Its own React DOM, extension messages and permitted APIs | That a popup stays mounted after a tab opens |
| MV3 background worker | Messages, tabs, storage, permitted fetches and timers while alive | A page document, persistent globals or guaranteed timer execution |
| Isolated content script | Page DOM, rendered text, attributes and canvas elements | Direct access to page JS variables or trustworthiness of DOM text |
| Dashboard page | Its DOM, web storage, socket and exposed external messaging | Privileged access to a different origin's DOM |
| Managed Playwright page | Browser automation over a dedicated page | The user's ordinary Chrome sign-in state |

Chrome can stop an idle extension worker, typically after about 30 seconds without activity. Events can wake a new instance. Long operations and fetches have additional limits. A saved task survives better than a timer, lock or image in RAM. Page scripts and content scripts normally use separate JS environments while sharing the same DOM. A content script can observe a misleading label. Validate it again before acting. [Worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle) · [Content scripts and isolated worlds](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)

**Interview check.** “Why can't the worker query a seat directly?” It has no document for the target page. The content script reads the DOM, returns a serializable observation and receives a limited action. The worker compares the observation with the intended booking.

<a id="ch-03"></a>

## 03 · System architecture and selection of a route

**What and why.** A route is the path a request takes through the software. TaskPilot combines a browser extension, an optional local web application and a local automation server. These programs do different jobs. The browser session required by the request is the best starting point for an architecture explanation.

```mermaid
flowchart TB
  U[User] --> X[Popup or side panel]
  U --> W[React dashboard 5173]
  X -->|runtime messages| S[MV3 worker]
  W -->|external commands| S
  W <-->|booking relay or agent events| N[Node and Socket.IO 3001]
  S <-->|task and settings| D[Chrome local storage]
  S <-->|window progress| H[Chrome session storage]
  S <-->|tab messages| C[BookMyShow content script]
  C <--> B[Page DOM and canvas]
  S -->|injected functions| Y[Classroom and YouTube]
  S -->|optional extraction| P[Gemini or OpenAI]
  S -->|consented crop| G[Gemini vision]
  N --> M[In-memory MCP client and servers]
  M --> L[Homepage directory]
  M --> R[Playwright Chromium]
  N -->|optional planning| G2[Gemini]
  N -->|lookup and confirmation| O[Windows]
```

Read the left path as browser-owned automation. The booking worker reads settings, asks the selected provider for structured details when configured and issues actions through a content script. The React UI receives progress from storage. The dashboard can reach the same worker through external messages. The server never obtains a handle to the user's installed extension by opening its own Chromium page.

Read the server path as an independent capability. `attachAgent` creates per-socket state. `runBrowserTool` binds an approved plan to a callback using a dedicated Playwright page. MCP messages stay inside the Node process. The public site, model provider and browser are still external dependencies. Windows application launching is a different socket workflow.

### Decision tree for the dashboard

```mermaid
flowchart TD
  I[Dashboard instruction] --> B{Movie mode?}
  B -->|yes| R[Socket relay and external extension message]
  B -->|no| T{tabCommand recognized?}
  T -->|yes| X[RUN_BROWSER or manual URL fallback]
  T -->|no| O{openCommand result?}
  O -->|literal URL| U[Open validated HTTPS address]
  O -->|lookup| W[Saved homepage or Windows lookup]
  O -->|invalid| E[Show input error]
  O -->|directory or other| C{Course request?}
  C -->|yes| F[OPEN_COURSE or manual Classroom]
  C -->|no| D{Known launch target?}
  D -->|Classroom| H[Open Classroom]
  D -->|other target| M[Reserve tab and resolve via MCP]
  D -->|no| A[agent start and managed browser]
```

**Follow the code.** `web/main.jsx:378–460` computes `tabCommand`, `requestedCourse` and `openCommand`, then branches. The tab route takes priority. `web/open-command.ts:14` deliberately leaves course names to the course handler. A directory result rewrites the goal to a canonical open command. A supported literal URL can include a path, query and fragment. The homepage resolver in `web/launch.ts:26` is narrower. Unsupported multi-step requests can fall through to the planner for validation or rejection.

| Instruction and surface | Execution owner | Successful evidence |
| --- | --- | --- |
| Movie request in popup | `service-worker.ts → task-adapters.ts → TM` | Persisted task, approval, verified page steps, handoff |
| Movie request on dashboard | `web/main.jsx → server/index.ts → same web page → worker` | Correlated response and later state reads |
| “Search Google for Python” | `shared/browser-command.ts → background/browser-command.ts` | A new tab was requested. No general search-result verification here |
| “Open CN class” | `web/launch.ts → background/classroom.ts` | Verified course ID or an in-page chooser |
| “Open YouTube and play Python tutorials” | `background/youtube.ts` | Matching watch ID, non-ad playback advanced |
| “Open GitHub” from dashboard | Directory resolution through `A/session.ts` and `A/mcp.ts` | Expected and returned destination agree |
| “Open example.org/CourseA” on dashboard | `publicAddress → openAddress` | Browser launch or fallback link |
| “Open Calculator” on dashboard | `apps:lookup → apps:open → windowsApp` | User-approved launch requested |
| “Search MDN for Array and open the closest result” | `A/planner.ts → A/mcp.ts → A/browser.ts` | Verified destination and compatible visible heading |

**Alternative and cost.** One server-only controller could reduce duplicated routing, but controlling a signed-in tab would then require another bridge or a managed profile. One extension-only product would lose the current Node and Windows integration. The split supports both contexts and also creates several different meanings of “success.” Interviewers often ask which component owns the tab, which component stores task state and whether Gemini is required.

<a id="ch-04"></a>

## 04 · Four end-to-end walkthroughs

### A. A booking with one missing answer

Use the request from `test/booking-browser.test.mjs:8–35`. “Book two Gold tickets for Idupu Kayitham in Hyderabad tomorrow evening in Telugu 2D.” That test checks local preparation after cancelling an older extraction. The navigation and seat steps below continue the example with illustrative page evidence. They are not a record of a live booking.

```mermaid
sequenceDiagram
  actor U as User
  participant V as React view
  participant W as Worker
  participant S as Chrome storage
  participant P as Provider
  participant C as Content script
  U->>V: Enter request and submit
  V->>W: START_TASK
  W->>S: Write PARSING
  opt Key configured
    W->>P: Request structured booking fields
    P-->>W: JSON or classified error
  end
  W->>S: Save missing seat position
  S-->>V: Change triggers GET_STATE
  U->>V: Center
  V->>W: ANSWER_REQUIREMENT
  W->>S: WAITING_FOR_APPROVAL
  U->>V: Approve summary
  V->>W: APPROVE_TASK
  W->>S: OPENING_BOOKMYSHOW then RUNNING
  loop While evidence supports the next action
    W->>C: Observe active booking tab
    C-->>W: Controls, text, URL and flags
    W->>S: Save pending action
    W->>C: Perform a guarded action
    C-->>W: Dispatch result
  end
  W->>S: PRICE_HANDOFF after verification
  S-->>V: Show selected labels for review
```

1. `TaskApp` holds the text and consent checkbox. `send` calls `chrome.runtime.sendMessage`. The worker validates the sender and message, then resolves the BookMyShow adapter.
2. `startTask` trims the text, checks length and the current task, assigns a UUID, creates scoped consent and writes `PARSING`. With no selected-provider key it proceeds locally.
3. `prepareBookingRequest` finds the film, removes the title from the remaining text, identifies the city, language, date, count and tier, then normalizes preferences. For an illustrative local day of 2026-12-16, tomorrow resolves to 2026-12-17 in the configured zone.
4. `missingField` encounters `seatPosition`. `answerRequirement("Center")` validates it for two tickets. The next status is `WAITING_FOR_APPROVAL`. No BookMyShow tab is required yet.
5. Approval opens `https://in.bookmyshow.com/`. The worker saves the tab ID and inspects it. Suppose it observes two matching shows at 18:10 and 20:00. Both fit the default evening range. A stable eligible list and a unique earliest time allow the 18:10 choice.
6. It stores the pending show. A dated header must then support that choice. It checks ticket count and Gold availability, and may set a quantity and open the map. A different time, conflicting count or missing requested venue can stop progress.
7. If the page exposes verified clickable seats, it selects a block one seat at a time. On a canvas it needs the separate consent and image path in 09. Success returns labels and a review handoff. The user decides what to do on the booking site.

An illustrative **partial** request after the answer looks like this. The additional fields on the complete object include cinema, area and budget.

```json
{
  "movie": "Idupu Kayitham",
  "city": "Hyderabad",
  "language": "Telugu",
  "format": "2D",
  "date": "2026-12-17",
  "ticketCount": 2,
  "seatPosition": "Center",
  "timeRange": { "start": "17:00", "end": "22:00" },
  "seatCategory": "Gold"
}
```

### B. How a dashboard booking reaches Chrome

```mermaid
sequenceDiagram
  participant D as Dashboard
  participant N as Node relay
  participant W as Extension worker
  D->>W: OPEN_BOOKING_PANEL during user click
  D->>D: Create UUID and mark pending
  D->>N: task-command with requestId and message
  N->>N: Validate and start 120 second timeout
  N->>D: extension-command on same socket
  D->>W: runtime.sendMessage using extension ID
  W-->>D: ExtensionResponse
  D->>N: extension-result with requestId
  N->>N: Validate envelope and clear timer
  N-->>D: task-command-result
  D->>D: Match pending UUID and update state
```

The server can validate, correlate and time out messages. The page has access to `window.chrome.runtime.sendMessage`, which is why it participates twice. The dashboard also polls `GET_STATE` every 1,500 ms when connected and an ID is present. A timed-out reply says the relay did not receive usable evidence. Check current state before submitting another action.

### C. Managed public research

```mermaid
sequenceDiagram
  participant D as BrowserAgent
  participant S as Socket session
  participant P as Planner
  participant M as MCP pair
  participant B as Playwright
  D->>S: agent:start with MDN follow request
  S->>P: planRequest
  P->>P: explicitPlan or Gemini then parsePlan
  P-->>S: Validated follow plan
  S->>B: Launch headed Chromium and create page
  S->>M: List tools and call browser_follow
  M->>M: Match action and authorized plan
  M->>B: Execute browse callback
  B->>B: Search, choose, reread and verify heading
  B-->>M: Title, URL and labels
  M-->>S: Parse tool output and close pair
  S-->>D: agent:update Verified
  D->>S: agent:stop when finished
```

“Search MDN for Array and open the closest result” includes an explicit selection. The dashboard avoids its simple-search shortcut. The local planner can produce `{"action":"follow","site":"mdn","query":"Array","selection":"closest"}`. A verified page remains open for review after successful execution. The 90-second timer bounds the active run and is cleared in `finally`. It is not a 90-second lifetime for every successfully opened browser.

### D. An uncertain click

On the simulated seat map a gesture for H15 may cause the site to select both H15 and H16 after a delay. The worker writes `pendingSeatClick` before sending the gesture. If the evidence arrives too late, it stops. On Continue it reads two fresh images and reconciles selections without sending another gesture. In the `late` fixture, `window.chosen` contains only H15 while the verified result contains both seats. This is a useful example of the difference between a command, an acknowledgment and the effect. See `test/best-seats-browser.test.mjs:210–219`.

**Alternatives.** Fixed sleeps and blind retries make short demos easy but can toggle the same seat twice. Independent observation adds latency and code paths. Ask what the application can safely do if the browser closes between dispatch and verification. Section 07 explains the persistence limits.

<a id="ch-05"></a>

## 05 · React, dictation and Manifest V3

### React from the first render

**What and why.** React is a UI library. A component describes what should be visible for its current inputs. A prop is supplied by its parent, state is remembered by a mounted component and an event handler runs after an interaction. JSX is markup-like JavaScript syntax. TSX allows the same syntax with TypeScript types. React DOM turns component output into browser DOM updates. The work of a booking must outlive an individual view.

1. `popup.html`, `sidepanel.html` and `options.html` under `browser-extension/` load `src/ui/app.tsx`. Its final lines call `createRoot`, choose `SettingsApp` for the options path and otherwise wrap the booking UI in `Assistant`. The popup sets `compact`. The shell includes fallback instructions for a failed bundle.
2. `AppErrorBoundary` is a class component for render failures. Async command errors have their own handling in `send` and `useCommand`. The command hook sets busy state, runs the message, refreshes and clears busy state. Local busy state helps prevent repeated submissions from that view.
3. `useExtensionState` requests `GET_STATE`, stores the response, watches `chrome.storage.onChanged` and unregisters its listener when the view unmounts. `TaskApp` preserves a failed preparation draft when the conditions at lines 369–372 hold. `TaskView` shows prompts, choices, approval buttons and activity according to the persisted status.
4. `SeatMapPreview` shows a transient visual proposal. The effect around `app.tsx:164` checks whether the response still belongs to the active view. A remounted page can request the current preview, but images can disappear when the worker restarts.
5. `Assistant` gets the current window, reads session keys, observes tab activation and updates, and removes listeners on cleanup. A ref keeps the latest course status available to event handlers. `SettingsApp` edits the provider, model, timezone, preferred range and category. Testing a connection saves settings before sending `TEST_PROVIDER`.
6. `web/main.jsx` separately uses React state for mode, input fields, consent, results and connectivity. A ref holds pending request IDs. `BrowserAgent` also holds a reserved tab and activity. The dashboard's socket is created at module scope. Effects own subscriptions. `web/style.css` and `E/ui/style.css` define cards, responsive controls, focus indicators and highlighted selections. `voice-input.css` styles speech controls.

A simplified reading of `E/ui/app.tsx:59–68` follows.

```tsx
useEffect(() => {
  void refresh();
  chrome.storage.onChanged.addListener(changed);
  return () => chrome.storage.onChanged.removeListener(changed);
}, []);
```

The effect runs after mounting. `void` discards the promise result while `refresh` handles its work. Registration subscribes to changes. The returned function removes the same callback. The empty dependency list ties this subscription to the component's mounted lifetime. In the source, `changed` filters for the local task and settings keys. An event-driven subscription saves unnecessary polling in the extension. The dashboard uses timed refreshes because its external message channel does not directly subscribe to extension storage. [React effect lifecycle](https://react.dev/reference/react/useEffect)

**Alternative and limit.** A shared Redux store could centralize UI state, but it would still need persistence and messaging across extension contexts. Vanilla DOM updates need fewer dependencies at the expense of manual synchronization. Local hooks keep small interactions close to each component. They cannot serialize competing commands from two views.

### Voice is an input method

**What and why.** Dictation produces an editable draft. No recognizer in this code decides whether an action should execute. Both UIs reuse `E/ui/voice-input.tsx`, `voice-recognition.ts` and `voice-text.ts`.

| Trigger | State and implementation | Recovery |
| --- | --- | --- |
| Dictate | Save the field, original value and selection. `englishDictation` looks up browser SpeechRecognition support and enters `starting`. | Unsupported or start error returns to typing. Start watchdog is 15 seconds. |
| Recognition starts | `listening`, single utterance, interim results enabled. A 60-second timer requests stop. | Unsupported en-IN can retry en-US only before a preview and before finishing. |
| Hypothesis changes | Rebuild preview from all current segments. Only complete final segments establish final text. | Revising “one” to “two” avoids appending both hypotheses. |
| Stop, speech end or final text | `finishing` waits for end with a 7-second fallback. Final text flows to `spokenText` and `insertSpeech`. | Interrupted textarea input may be offered as partial text for explicit use. |
| Escape, discard, hiding or cleanup | Abort and invalidate the old session. Return to idle, represented by no active phase. | Late events check recognizer identity. A changed draft or disconnected field prevents insertion. |

Ordinary text replaces a selection or inserts at the caret. Select controls, ticket count and format replace the complete answer. The formatter handles examples such as “two tickets” and “IMAX three D”. A length guard and caret restoration protect the editor. A live region exposes updates to assistive technology. `MicrophoneSettings` uses `getUserMedia` and stops the acquired tracks. The browser's recognition service may process audio remotely. The application has no identified audio upload or persistence path of its own. [MDN speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)

**Alternative and limit.** A dedicated transcription service could offer more languages and consistent responses but would add an audio transfer and a new privacy decision. Browser recognition reduces application infrastructure and varies by browser. A likely interview question is why an interim transcript cannot initiate booking. It is tentative and still subject to correction, so the user submits the final draft.

### Manifest and trust boundaries

`browser-extension/manifest.json` is the browser's package contract. Manifest V3 declares a module service worker, toolbar popup, side panel, options page, permitted hosts and content scripts. It also limits which web origin can request external messaging. The module worker registers listeners at top level so events can reach a fresh instance.

| Declaration | What TaskPilot does with it | Limitation |
| --- | --- | --- |
| `storage` | Stores the current booking and settings locally, per-window status in session storage | Storage permission alone provides no encryption guarantee |
| `tabs` | Reads tab URLs and status for matching and verification, focuses or updates tabs | Tab metadata is sensitive. Permission to inspect page contents is separate |
| `sidePanel` | `openLivePanel` opens a view and writes a window-scoped request | Chrome requires a user action for the open operation. An asynchronous relay can lose the gesture |
| `scripting` | Injects a missing connector or named lookup functions | Needs applicable host access or a temporary grant |
| `activeTab` | Supports user-invoked observation and certain screenshot fallbacks | Temporary grant. Navigation, closing the tab and restricted pages limit access |
| BookMyShow apex and subdomains over HTTPS | Automatic `content.js` at `document_idle` and guarded site interaction | Site changes and origin transitions can invalidate observations |
| `classroom.google.com` | Injects course lookup on demand into a checked Classroom page | Does not supply an OAuth token or grant account roles |
| OpenAI and Gemini API hosts | Cross-origin requests from extension code | Requires the selected provider's configured access |
| Optional `www.youtube.com` | Requested for selection or playback | Declining leaves the results for manual use |
| `http://127.0.0.1:5173/*` | Local bridge script and `externally_connectable` | Origin-specific. A different hostname or port is a different origin |

See [Chrome activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab), [side panel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel) and [scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting).

### Messages from click to handler

**Implementation.** `E/background/message-security.ts` checks the sender URL, extension host and allowed internal paths, or an exact local dashboard origin for external callers. When a sender ID is supplied it must match. `E/shared/messages.ts` uses strict discriminated unions. A discriminator is a field, here `type`, that selects the permitted structure. The worker also handles browser and course commands in separate branches before generic parsing.

| Caller | Accepted operations and conditions |
| --- | --- |
| Internal and external booking messages | `GET_STATE`, `START_TASK`, `ANSWER_REQUIREMENT`, `APPROVE_TASK`, `CONTINUE_TASK`, `CHOOSE_OPTION`, `CANCEL_TASK`, `FOCUS_TAB`, `OPEN_OPTIONS`. External approval and continue carry no automatic-selection ID. A start can include screenshot consent. |
| Internal schema only | `SAVE_SETTINGS`, `TEST_PROVIDER`, `OBSERVE_ACTIVE_TAB`, `CAPTURE_SEAT_MAP_DIAGNOSTICS`, `GET_SEAT_MAP_PREVIEW`, `SELECT_BEST_SEATS`, `ANALYZE_SEAT_MAP`, `APPROVE_SEAT_MAP_PLAN`. Some are support APIs without a normal visible button. |
| Popup or panel branches | `RUN_BROWSER`, `STOP_BROWSER`, `OPEN_COURSE`, `STOP_COURSE` with a valid window ID. Only the panel path accepts a resume tab ID. |
| Direct dashboard branches | `RUN_BROWSER` requires the sending tab to be active, frame 0 and the expected keys. `OPEN_ASSISTANT`, `OPEN_BOOKING_PANEL` and `OPEN_COURSE` have their own checks. An active top-frame check is not universal across all external operations. |
| Worker to page | `TASKPILOT_OBSERVE`, `TASKPILOT_OBSERVE_GENERIC`, `TASKPILOT_ACTION`, `TASKPILOT_SEAT_IMAGE`, `TASKPILOT_SEAT_POINTER`. Development mode also has `TASKPILOT_DUMP_PAGE`. |

In `E/background/service-worker.ts:99–190` asynchronous handlers start a promise, call `sendResponse` on completion and return literal `true` to keep the response channel open. A rejected or immediately completed command can reply synchronously. `dispatch` uses a `never` check for compile-time exhaustiveness. At runtime malformed input is rejected before dispatch. [Chrome message passing](https://developer.chrome.com/docs/extensions/develop/concepts/messaging)

**Trade-off and oral test.** A persistent port can stream updates but introduces disconnect and reattachment handling. Here one-shot messages plus storage changes fit a popup that may disappear. Ask which validation protects a dashboard trying to set `autoSelectForTask`. Both the relay's allowed shape and the external schema exclude the field.

<a id="ch-06"></a>

## 06 · Understanding requests and AI integration

### Where machine learning actually enters

**Generative AI** produces new output from context, such as a JSON interpretation of a sentence. An **agent** connects a goal to observations and actions. **Agentic behavior** describes the extent to which software can choose steps, use tools, check results and adapt. These terms describe behavior across different frameworks. TaskPilot combines bounded agent behavior with conventional rules. The booking loop is implemented in TypeScript. A model does not generate each DOM command in this loop.

| Path | Input and output | What the model cannot decide here |
| --- | --- | --- |
| `E/ai/api-client.ts` | Instruction and extraction rules → booking fields via Gemini or OpenAI | The approved tab, next click, payment or visual consent |
| `E/ai/seat-map-vision.ts` | Gemini receives a map crop, measured hints and booking context → rows, labels, states and coordinates | Final authorization or raw execution code |
| `A/planner.ts` | When local parsing fails, Gemini receives a public browsing instruction → one proposed plan | Arbitrary script, tool name or destination URL |
| `server/ai.ts` | Older `decide` helper describes a page-driven decision protocol | It is not wired into the current server entry point |
| Browser shortcuts, Classroom, speech formatting, local seat scoring | Regular code and browser APIs | No Gemini dependency in those routines |

A model is a learned mapping from a prompt to output tokens. Tokens are chunks of text or model-specific representations. A system instruction sets the task, user content supplies data, and a schema constrains output. Temperature zero reduces sampling variation without establishing factual correctness. There is no training pipeline, retrieval index, persistent conversational model memory or evidence of multi-agent negotiation. The relevant context is supplied anew by the application.

### Text extraction, line by line

1. `TM:startTask` obtains settings. `configured` tests the selected provider's trimmed key. The task starts with a blank request. The worker records consent only when configured and requested.
2. `api-client.ts:108` builds the extraction prompt. It provides the configured local date and timezone, daypart ranges and the instruction to leave unknowns missing. It distinguishes a price tier from language, screening format and position. It disallows invented critical details and paid extras.
3. `parseBookingInstruction` sends a JSON POST. Gemini uses `/v1beta/models/{model}:generateContent` and an API key header. OpenAI uses `/v1/chat/completions` and bearer authorization. Model names in `E/shared/defaults.ts` are `gemini-3.5-flash-lite` and `gpt-4.1-mini`. These are source defaults. Provider availability and account access were not tested.
4. Gemini asks for scalar `timeStart` and `timeEnd`, uses empty strings and zero for unknowns and normalizes them to nullable fields. OpenAI requests a strict JSON schema with nullable properties and a nested time range. Neither extraction schema directly supplies a trusted seating position. The active parser recovers format and position locally.
5. Decode the HTTP response, extract content from candidates or choices and decode the embedded JSON. An explicit relative or ISO date can override model output. `BookingRequestSchema.safeParse` validates the normalized object. A shape failure is classified as `ModelUnavailable`. Model token metadata is converted to numeric counters.
6. `prepareBookingRequest` combines quoted or labelled fields, explicit wording and model suggestions. `normalizeExplicitPreferences` re-evaluates time, format, language, ticket count and tier. The final request is assembled locally. The Zod check earlier in the pipeline is not a complete second validation of every merged field.
7. `criticalFields` checks movie, city, language, format, date, ticket count, seat position, time range and category in that order. `location`, `cinema` and `maxTotal` are additional constraints when present. The user sees one pending field at a time.

**Trace a subtle case.** In “Book two Gold tickets for "Gold"”, the tier and title share a word. The parser removes a title occurrence before scanning for preferences. That reduces collisions. Simple string replacement can still remove the wrong occurrence when a word repeats. Quoting and reviewing the summary are useful. The local title parser's exact quote and label rules are in `booking-instruction.ts:18–55`.

| Helper | Input → outcome | Why it matters |
| --- | --- | --- |
| `explicitTicketCount` | “two Gold tickets” → 2. “3D” alone → unresolved | A number must be attached to a ticket or seat expression. The merge can still use a model count. |
| `explicitFormat` | “IMAX 3D” → one canonical format. Conflicting formats → null | Avoids treating 3D as a tier |
| `parseShowtimePreference` | “7 PM” → 19:00 to 19:00. “6–9 PM” → 18:00 to 21:00. “earliest” → entire day | Rejects a reversed range. A single time has no implicit tolerance |
| `localDate` | Uses `Intl.DateTimeFormat` in the configured zone and UTC calendar operations | Rejects invalid or past dates. Relative dates depend on the local day |
| `statedSeatCategory` | Checks explicit words and rejects format or position vocabulary | An inferred default alone cannot prove intent |
| `parseSeatPosition` | “G6 and G5” for two → “G5, G6”. “G5 and H6” → invalid | Requires a single row and consecutive numbers |
| `requestedCity` | Uses destination wording and known aliases such as hyd | Prevents a previous city from automatically winning |

### Retries, cancellation and failure classification

```ts
const backoff = 400 * 2 ** attempt;
const delay = retryDelay(attempt, response?.headers.get("Retry-After") || null);
if (quota || delay > 5000 || attempt >= 2) {
  throw new ModelUnavailable("provider unavailable");
}
```

These lines condense `E/ai/model-request.ts:11–16,65–78`. The error text is shortened. With a zero-based attempt number, the ordinary waits are 400 ms and 800 ms. The next line incorporates the later of the computed delay and a valid provider suggestion, in seconds or HTTP date form. The guard ends the sequence on recognized quota exhaustion, a wait above five seconds or the third failed attempt. There is no random jitter in this helper.

| Case | Current behavior |
| --- | --- |
| 408, eligible 429, 500, 502, 503, 504, selected network and timeout errors | Up to three attempts per call with a new deadline. Caller cancellation is checked separately. |
| Success with unreadable HTTP JSON, missing content or invalid booking schema | The decoder can throw `ModelUnavailable` directly. Local preparation can start without using all retries. |
| 401 or 403 during booking extraction | Provider-specific configuration error. A plain error can reach `FAILED`. Recheck provider and model settings. |
| No configured booking key | Skip the provider and prepare locally. No visual analysis without a configured Gemini provider and consent. |
| Long cooldown or recognized usage limit | Stop early. Booking extraction can use local preparation. Server planning reports failure after its local parser has already declined. |
| Cancel while parsing | Abort the controller. Before committing results, check signal, task ID and `PARSING`. A late response should not overwrite a newer booking. |
| Vision failure | Return to analysis or manual review as appropriate. A model retry never authorizes another seat gesture. |

The timeout per fetch is 8 seconds for extraction, 10 seconds for managed planning and 30 seconds for vision. The extension's provider test uses a separate 20-second metadata request. With no server delay hint, three extraction timeouts plus two ordinary waits sum to about 25.2 seconds before overhead. This is an arithmetic estimate for that scenario. Actual latency was not measured. Vision and browser scheduling may add further delays.

**Why the résumé mentions six.** `server/retry.ts` defines `GEMINI_MAX_ATTEMPTS = 6`. Its base delay starts at 2,000 ms, doubles to a 30,000 ms cap and is multiplied by a random factor from 0.8 up to 1.2. The result also respects the parsed server delay subject to the cap. `server/ai.ts:112–175` has a separate outer loop for up to two decision passes. Six is a per-pass network-attempt limit in that older code. `A/planner.ts:2` imports the three-attempt helper. Do not combine those claims.

**Alternatives and interview prompt.** Local-only parsing offers privacy and predictable behavior for recognized phrases. A model broadens interpretation while adding latency, cost and possible fabrication. A strict schema proves the shape of a date, count or action. What proves it belongs to this request? Explicit text checks, independent page evidence and human review do different parts of that work.

### Provider debugging exercise

The following are illustrative **fragments**, not complete schema-valid payloads. They show the same missing category and count in two wire formats.

```json
{
  "geminiFragment": {
    "seatCategory": "", "ticketCount": 0,
    "timeStart": "17:00", "timeEnd": "22:00"
  },
  "openAiFragment": {
    "seatCategory": null, "ticketCount": null,
    "timeRange": { "start": "17:00", "end": "22:00" }
  }
}
```

Follow the values through `api-client.ts:120–153`. `normalizedText` maps a blank category to null. A nonpositive Gemini count becomes null. A time range is built only when both endpoints exist. OpenAI's full result reaches the runtime booking schema without this provider conversion. After validation, `booking-instruction.ts:63–74` deliberately sets `timeRange` to null in the intermediate object. `normalizeExplicitPreferences` then parses the user's own timing words. A provider-suggested evening window alone does not establish that the user requested evening.

**Practice diagnosis.** Suppose the provider returns 2D as a category for “two tickets in Telugu 2D.” That can be a valid string while the meaning is wrong. `validSeatCategory` rejects format language. `explicitFormat` can still preserve 2D. A missing tier eventually leads to a question. This example separates transport decoding, shape validation, business validation and user confirmation.

<a id="ch-07"></a>

## 07 · The complete booking state machine

**What and why.** A state is the program's named answer to “What can happen next?” A transition changes that answer in response to an event. A guard is a condition that must hold before the change. An effect is a side effect such as opening a tab. A booking spans multiple documents, approvals and asynchronous tasks. Saving a state makes the reason for waiting visible to both the user and a later worker invocation.

**Implementation.** `E/shared/types.ts:52–67` declares exactly **15** values of `TaskStatus`. `TM:120–137` records progress. The architecture is a hand-written state machine distributed across handlers. No state-machine framework or centrally enforced transition matrix was found. “No current task” is absence of a record. There is no `IDLE`, `COMPLETED` or `SUCCESS` booking status.

```mermaid
stateDiagram-v2
  [*] --> PARSING
  PARSING --> WAITING_FOR_REQUIREMENTS: gaps
  PARSING --> WAITING_FOR_APPROVAL: ready
  PARSING --> FAILED: extraction error
  WAITING_FOR_REQUIREMENTS --> WAITING_FOR_REQUIREMENTS: next gap
  WAITING_FOR_REQUIREMENTS --> WAITING_FOR_APPROVAL: ready
  WAITING_FOR_REQUIREMENTS --> RUNNING: corrected in existing tab
  WAITING_FOR_APPROVAL --> WAITING_FOR_REQUIREMENTS: repair
  WAITING_FOR_APPROVAL --> OPENING_BOOKMYSHOW: approve
  OPENING_BOOKMYSHOW --> RUNNING: tab saved
  OPENING_BOOKMYSHOW --> FAILED: open error
  RUNNING --> RUNNING: act and inspect
  RUNNING --> WAITING_FOR_DECISION: multiple exact movies
  WAITING_FOR_DECISION --> RUNNING: revalidated choice
  RUNNING --> WAITING_FOR_USER: uncertain result
  RUNNING --> LOGIN_HANDOFF: sensitive interaction
  RUNNING --> BLOCKED: restriction
  WAITING_FOR_USER --> RUNNING: continue
  LOGIN_HANDOFF --> RUNNING: continue
  BLOCKED --> RUNNING: recheck
  RUNNING --> WAITING_FOR_SEAT_ANALYSIS: consent or fresh map
  WAITING_FOR_SEAT_ANALYSIS --> RUNNING: analyze
  RUNNING --> WAITING_FOR_SEAT_APPROVAL: proposal
  WAITING_FOR_SEAT_APPROVAL --> RUNNING: approve or reanalyze
  WAITING_FOR_SEAT_APPROVAL --> WAITING_FOR_SEAT_ANALYSIS: changed map
  RUNNING --> PRICE_HANDOFF: review
  RUNNING --> PAYMENT_HANDOFF: payment route
  RUNNING --> FAILED: exception
  RUNNING --> CANCELLED: cancel
  PRICE_HANDOFF --> CANCELLED: end task
  PAYMENT_HANDOFF --> [*]
  CANCELLED --> [*]
  FAILED --> [*]
```

The diagram shows normal paths and representative exits. The tables include cross-cutting transitions that would obscure the diagram. A new task creates a **new ID**. It does not revive the old object.

### Every state, event and guard

| State | Entry or purpose | Legal next work and recovery |
| --- | --- | --- |
| 1 · `PARSING` | `startTask` accepts trimmed 1–2,000 character input and no conflicting task or preparation | A retry can save the same state. Local/model result goes to requirements or approval. Unexpected error → failed. Cancel aborts preparation. |
| 2 · `WAITING_FOR_REQUIREMENTS` | Missing field, old category requiring repair or missing seat position | Answer requires `pendingField` and valid nonempty input. Invalid input returns an error and preserves the question. Another gap repeats. Finished with a tab → running, otherwise approval. |
| 3 · `WAITING_FOR_APPROVAL` | Required data available for review | Approval checks status, category, position and missing fields. Repair may return to requirements. A valid approval saves opening. No automatic tab creation on parse completion. |
| 4 · `OPENING_BOOKMYSHOW` | Approval saved before `openBookingTab` | Save returned tab ID and running. Open error → failed. An update can advance only if it already matches the stored booking tab. |
| 5 · `RUNNING` | Inspect, act, verify, analyze or reconcile | Normal loop continues through tab completion or timers. Next evidence can lead to a user pause, decision, either seat wait, login, blocking, price, payment or failure. |
| 6 · `WAITING_FOR_USER` | Ambiguous time, missing verification, wrong budget, moved seat, unexpected selection or other recoverable issue | User examines the connected page. Continue may require category repair, otherwise restores running. With a pending canvas gesture, the next work is read-only reconciliation. |
| 7 · `WAITING_FOR_SEAT_ANALYSIS` | Canvas ready without consent, unusable image, no acceptable block, changed review image or clear map after recheck | Analysis requires correct state, tab, provider, consent, count, tier and no unresolved click. `SELECT_BEST_SEATS` also checks the task ID. Accepted analysis saves running. A rejected precondition can leave state unchanged. |
| 8 · `WAITING_FOR_SEAT_APPROVAL` | Stored proposal with coordinates and image identity, or verified partial selection | Approve matching observation and image or request reanalysis. Changed initial capture → analysis. A mismatched booking or stopped automation can go directly to user review. Stale supplied approval IDs are rejected. Successful validation → running. |
| 9 · `LOGIN_HANDOFF` | Visible sensitive fields or login and contact signals | User handles authentication on site. Continue with a tab rechecks. Remaining signals can cause another handoff. |
| 10 · `WAITING_FOR_DECISION` | Multiple distinct exact movie events | `chooseDecisionOption` requires a saved ID and currently visible matching link. Record a manual decision and return to running. A stale choice throws without clicking. |
| 11 · `PRICE_HANDOFF` | Seats verified or an optional food-and-beverages route reached | Review details on site. No normal Continue or purchase operation exists here. End via cancellation to start another task. Closing its tracked tab can mark it failed. |
| 12 · `PAYMENT_HANDOFF` | A payment, checkout or billing pathname is observed | Automation stops. No cancel/continue or removal failure handler here. A fresh request may replace this task. |
| 13 · `BLOCKED` | Restriction flag or explicit off-site observation guard | Continue only re-inspects after legitimate resolution. Another restriction stops again. `startTask` permits replacement, although the UI still displays this as active. |
| 14 · `FAILED` | Unexpected preparation, navigation or advancement error, or relevant tab removed | Normal UI allows a new task. Some preparation failures restore the previous instruction. Adapter cancellation is also possible at code level. No general resume-from-failed method. |
| 15 · `CANCELLED` | User cancellation saved | Tab is left open. Running tab events should no longer advance this state. Start a new ID. Repeated cancel is rejected. |

### Cross-cutting transitions that interviewers miss

- `TM:1746–1760` accepts cancellation for an existing task except `CANCELLED` and `PAYMENT_HANDOFF`. It aborts matching preparation, attempts zoom restoration, clears the in-memory preview and pending question/choices, then saves cancellation. The UI hides cancellation for failed tasks too. Cancellation cannot reverse site effects.
- `onBookingTabRemoved` ignores another tab, cancelled tasks and payment handoffs. Other matched tasks become failed. `onBookingTabUpdated` reacts to `complete` for running or opening tasks. A missing tab ID prevents matching.
- `continueTask` is restricted to user, login or blocked states with a known tab. It resets task-level automatic selection according to the new authorization. A pending manual language confirmation can set `languageVerified`. The handler may instead ask a category question. If a gesture is pending it prioritizes rechecking it.
- `startTask` accepts an absent task or an existing cancelled, failed, payment-handoff or blocked record when no preparation is active. `TaskApp` and the dashboard exclude only cancelled, failed and payment handoff from their active set. The resulting blocked-state difference is a useful UI/backend edge case.
- Some checks reject before saving. A thrown error in a command handler can return `ok:false` without a transition. `advanceTask` has a broader catch that rereads the current task and saves failure. For example, `inspectBookingTab` may reject an unapproved URL before the explicit `BLOCKED` branch can see it.
- An automatic vision proposal still passes through `WAITING_FOR_SEAT_APPROVAL` even if the authorized code immediately consumes it. The status can be brief. The manual approval API checks `observationId` and `imageFingerprint`. This is distinct from the initial booking approval.

### Smaller phases inside RUNNING

`bookingWait` stores a string phase, a deadline and sometimes a signature. The phases describe what a new observation should establish. They do not increase the count of booking statuses.

| Phase group in `TM:1045–1688` | What the worker is waiting for |
| --- | --- |
| `loading`, `reload` | Page readiness or a refreshed listing document. A saved `refreshDocument` helps identify an unchanged document. |
| `cityControl`, `open`, `cityTile`, `search`, `city` | Picker control, opened picker, tile effect, exact result and verified location. The tile gets 2 seconds before the same-document fallback. |
| `movieControl`, `movieInput`, `movieSearch`, `moviePrefix`, `movieOpening`, `movieDetails` | Discover input, search the full title for 4 seconds, optionally try the first word, verify the exact result and find the booking control. |
| `tickets`, `formatOptions`, `format` | Ticket navigation, unique language/format option and effect of the selection. |
| `calendar`, `date`, `listings`, `show` | Date availability, changed date, repeated candidate signature and chosen show confirmation. |
| `quantity` | A previous count action must become visible. Further progress also depends on pending category and setup flags. |

`begin` defaults to a 12-second phase deadline. `poll` preserves the deadline for the same phase, writes a signature and schedules another advance after 550 ms. Expiry leads to user review. Normal action reinspection is often scheduled after 900 ms. `advanceTask` waits 350 ms before observation and can schedule another check after a 500 ms URL race. Each wait is scheduled independently and may run later.

### Persistence and concurrency

```ts
if (advancingTabs.has(tabId)) return;
advancingTabs.add(tabId);
try {
  // Read the stored task, check identity and inspect the tab.
} finally {
  advancingTabs.delete(tabId);
}
```

This shortened `TM:993–1002,1695–1698` shows a process-local guard. The first line drops overlapping advances for that tab. The second marks ownership before an await. `finally` releases the guard on return or exception. A guard prevents overlap in this instance. It does not queue every event or guarantee exactly-once execution across crashes.

The task is rewritten as a whole. `addActivity` shifts the oldest entry when a normal append would exceed 150. Timers, `advancingTabs`, `preparation` and `seatPreview` are transient. `onStartup` resets storage access. It does not enumerate incomplete jobs and resume them automatically. A worker interruption in `PARSING` or opening can leave stale progress. A stored tab ID might no longer refer to a usable page. `TM:1691–1694` does not compare the original task ID in its broad catch. This is a potential stale-write race. It was not reproduced in testing.

**Alternative and interview challenge.** A reducer with explicit event types, a versioned record and one serialized writer could enforce more transitions centrally. It would require migration and recovery logic. The current design keeps guards close to site effects but makes full transition coverage harder. If a restart loses the preview, a safe response is to inspect again, reconcile pending gestures and request fresh review when needed.

<a id="ch-08"></a>

## 08 · DOM automation from navigation to a seat button

### The observation and action contract

**What and why.** An observation is a plain-data description of a page at one moment. It travels between execution contexts. An action is a restricted request such as “click the control with this temporary ID and expected name.” Passing a live DOM node between these programs would not provide a reliable reference.

1. `E/background/browser-manager.ts:59` focuses the recorded tab and window, checks URL and active identity, requests `TASKPILOT_OBSERVE`, checks both again and validates `BrowserObservationSchema`. The returned URL must agree with the tab.
2. `E/background/content-script-bridge.ts:46` normally uses `tabs.sendMessage`. A recognized missing receiver permits checking the tab URL, injecting `content.js` and resending once. Other errors propagate. A second missing receiver suggests reloading. This recovery is narrower than arbitrary action retry.
3. `E/content/content.ts:321` reads body text, title, headings, visible inputs and candidate controls. It detects special city, language, movie and quantity layouts. It filters sensitive elements and prioritizes important setup controls before truncation. Ordinary views may have 200 controls, listings or seat views up to 1,200. Typical booking text is capped near 6,000 characters. The general observation path can carry up to 12,000.
4. The content script keeps `latestControls` as DOM elements. The corresponding array index is the returned ID. Control data can include tag, role, name, href, selected or disabled flags, date, venue, availability and seat coordinates. `documentId` identifies a document instance. `observationId` identifies a reading. A URL alone cannot distinguish two renders.
5. `performBookingAction` checks the response. On the page, `performAction` calls `observe()` again and checks the current site, page restrictions, ID, name, visibility, disabled state, sensitive control signals and destination. Listing clicks can also carry a signature from `listingState`.
6. For an input, the code uses a native value setter and bubbling input/change events. A range action requires a compatible native slider, bounds and step. A normal control usually uses `element.click()`. City options have a specialized event path. A response that dispatch succeeded still requires reinspection.

The shared action schema allows `click`, `fill`, `setRange`, `navigate`, `scroll` and `wait`. The content handler returns immediately for `wait`. Time-based coordination happens in the worker. The visual pointer operation has a separate schema. The generic observation path is read-only for the caller. It strips search and fragment data, suppresses content on restricted pages and accepts safe HTTP(S) pages under suitable access.

### The order of domain decisions

| Step | Evidence required | When evidence fails |
| --- | --- | --- |
| Page restrictions | Approved HTTPS BookMyShow site, no restriction or sensitive workflow | Block, hand off or fail early during inspection |
| City | Normalized alias, route/title evidence and no conflicting header or open city input | Choose an exact tile. If still open in the same document, try exact search once. Stop on unresolved mismatch |
| Film | `sameMovie` after Unicode normalization and a small explicit correction list. `findExactMovieLinks` deduplicates event IDs | Full query, then possible prefix search with full-title verification. Multiple exact links require an explicit decision |
| Language and format | Unique option carrying the requested pair or supported listing evidence | Wait, then allow user verification. A manual continuation can acknowledge the pending version |
| Date | Valid local calendar date and route/selected chip agreement | Select a valid chip, observe refresh, pause on unresolved discrepancy |
| Time and venue | Enabled controls in an inclusive minute range, acceptable link/date and matching branch or area | Require a stable signature. Earliest tie goes to manual show choice. An already selected show is handled separately |
| Show confirmation | Dated header, selected-time signals or compatible route evidence in `confirmedBookingShow` | Retain `pendingShow` and wait, then pause. Alternative times elsewhere are weaker evidence |
| Ticket setup | One observed quantity, evidence of category availability and selected tier when required | Count chips or native range, then verify. Missing, unavailable or conflicting evidence prevents automatic advance |
| Seats | Reconfirm setup, then use labeled DOM controls or the canvas path | Review, correct, recheck or stop. An optional food route hands back to the user |

A concrete decision rule from `E/shared/showtime-selection.ts:117–134` filters the minute count between inclusive endpoints and sorts the eligible options. `TM:1565–1608` then checks site, date and venue and compares a serialized signature of the document, URL and options. A tie between two shows at 18:00 is a user pause. Two distinct exact film events are a `WAITING_FOR_DECISION` choice. Keeping those two cases separate prevents an incorrect explanation of the state machine.

### Counting, prices and one setup click

`selectedSeatCount` prefers a unique slider or highlighted popup count to an older summary behind the dialog. Conflicting active values yield unknown. `getSeatCategoryAvailability` gives unavailability precedence. “Filling Fast” can establish availability, but it says nothing about adjacent seats. `seatCategoryPrice` collects distinct currency amounts from matching rows. Several different prices or no price yield no unique amount.

On a budgeted booking, the worker compares a rounded price × count with `maxTotal` and binds the price to URL, document and category. For two tickets at ₹320 and a ₹600 ceiling the subtotal exceeds the ceiling by ₹40 and the flow pauses. A ₹700 ceiling would pass this specific check. Fees could still push the final bill over ₹700. `PriceBreakdown` can contain null fees, taxes and total.

`E/background/seat-setup-transition.ts:44` verifies popup, quantity, availability and a recognizable continue control. It sends one click and inspects up to three times, waiting 350 ms between later observations. The caller has additional waits. It accepts usable canvas geometry or available labeled buttons under the appropriate conditions. A stale setup flag prevents assuming that an unconfirmed click needs to be sent again.

**Alternatives and limits.** A fixed selector script is concise and sensitive to redesign. Text, roles, route checks and multiple signals provide richer evidence at higher complexity. Duplicate names, a repeated label after reordering, language changes, inaccessible frames, nonstandard controls and partially rendered lists can still break identification. Ask why `expectedName` alone cannot prove identity. Two buttons can have the same visible time at different cinemas.

<a id="ch-09"></a>

## 09 · Seat selection, computer vision and verification

**The problem.** A request for two seats requires a group. Picking the two most central available seats independently could put people in different rows or across an aisle. TaskPilot filters out ineligible choices, forms groups, ranks eligible groups and checks the result after each gesture. The algorithms differ by evidence source.

```mermaid
flowchart TD
  Q[Confirm showing, count and tier] --> D{DOM seats or canvas?}
  D -->|DOM| L[Parse labels and selection flags]
  L --> W[Group by row and slide window]
  W --> R[Rank and apply seating preference]
  R --> C[Click one verified button]
  C --> V[Observe selected labels]
  D -->|Canvas| G{Gemini consent and settings?}
  G -->|no| H[Ask or hand back]
  G -->|yes| P[Capture and crop map]
  P --> B[Measure green components]
  B --> M[Gemini reads labels and category]
  M --> A[Validate, match boxes and rank groups]
  A --> T{Automatic criteria and authorization?}
  T -->|no| U[Ask for proposal review]
  T -->|yes| F[Recheck page, image and geometry]
  U -->|approve| F
  F --> X[Save pending click and send one gesture]
  X --> V
  V -->|complete| E[Review before checkout]
  V -->|uncertain| H
  V -->|more required| Q
```

### Algorithm 1 · Clickable DOM seats

**Source.** `E/shared/seat-selection.ts:380–437`, `E/shared/seat-position.ts:39–71` and `TM:1441–1552`.

1. Parse a label into a row, number and normalized label. Save available coordinates. Only interactive, usable seats with available or existing selected evidence qualify.
2. Put candidates in a `Map` keyed by row. Turn required labels into a `Set`. Reject required labels missing from the eligible pool or a set larger than the request.
3. Encode rows in base 26 using A = 1. Thus A = 1, Z = 26 and AA = 27. Find the midpoint of the range of eligible row codes.
4. Deduplicate seat numbers within a row and sort numerically. Compute that row's midpoint from its smallest and largest eligible numbers.
5. Slide a fixed-size window of `k` tickets over each sorted row. Reject a numeric gap, a missing required label or a mismatch in the count of selected seats.
6. Score a block as `1000 × absolute row distance + absolute seat-number distance`. Smaller wins. This strongly favors middle row codes. `preferredBlock` then applies the user's position preference.
7. The worker saves `seatTargetLabels` and `pendingSeatSelection`. A later observation must confirm the clicked label. It revalidates the planned group before the next click. An unexpected selection or unavailable planned seat causes review.

**Worked example.** Suppose the only usable rows are F, G and H. The center code is 7. Row G has 4, 5, 7 and 8. For two people, the windows are [4,5], [5,7] and [7,8]. The middle window fails. Both remaining pairs are 1.5 units from the numeric center 6. A central pair in F has a row penalty of 1,000. A specific Row F preference can still filter the ranked list to F. A required G5 excludes [7,8]. Consecutive button numbers alone do not establish physical aisle spacing.

**Position semantics.** “Best available” keeps the first ranked group. Row and exact-label choices constrain the result. Left and right require a center on the requested side. Front and back require a known screen edge. When the screen is at the bottom, front means a larger vertical coordinate. No reliable marker means no automatic directional choice. Explicit labels must match the count and be consecutive in one row.

### Algorithm 2 · Find seat-shaped components in pixels

**Why.** On a canvas, a selector may find only one drawing surface. A vision model can read labels but can misplace a center. Local pixel analysis can find shapes but cannot reliably know a theater's category names. The application combines these signals.

**Capture.** `E/content/canvas-observation.ts` measures visible `.konvajs-content` containers and their canvas layers. The code uses DOM selectors and Canvas APIs. There is no direct Konva dependency. When possible it draws visible layers onto a blank canvas. `captureBookingScreenshot` falls back to `chrome.tabs.captureVisibleTab` when the connector supplies no usable image and no explicit error. The fallback can initially contain the entire visible tab. The image sent for vision is cropped.

`E/background/seat-map-capture.ts` checks the active tab, URL, expected seat route and safe observation, then rechecks identity and geometry after capture. It reads PNG dimensions. `screenshotFingerprint` computes SHA-256 over decoded image bytes. `canvasGeometryFingerprint` serializes viewport and layer information as JSON. These are two different comparisons. A hash detects byte changes but cannot establish that a seat means what the application thinks it means.

**Preprocessing.** `planSeatMapImageCrop` combines visible region/layer bounds, clips to the viewport, scales to screenshot pixels and produces one composite crop in this version. The code rejects an image older than 30 seconds at the freshness check, inconsistent observation times, a crop under 320 pixels wide or 140 high and a serialized inline request exceeding 20 × 1,024 × 1,024 bytes. `createImageBitmap` decodes image data. `OffscreenCanvas` lets a worker draw and inspect pixels without a page DOM.

**Connected components.** Read `E/ai/seat-grid.ts:11–63` as an iterative graph traversal. Each pixel is a vertex, with up to eight neighbors. Two green pixels can belong to the same component even if they touch diagonally.

```ts
const mask = new Uint8Array(width * height);
for (let p = 0; p < mask.length; p++) {
  const i = p * 4;
  const g = data[i + 1];
  if (data[i + 3] > 128 && g >= 100 &&
      g - data[i] >= 24 && g - data[i + 2] >= 16) mask[p] = 1;
}
```

- One byte per pixel starts at 0. The loop uses a linear pixel index. Four bytes per RGBA pixel explain `p * 4`. The offsets are red, green, blue and alpha.
- A sufficiently opaque pixel whose green value dominates red and blue enters the mask as 1. This is a fixed heuristic for the expected color scheme.
- For each remaining 1, push its index, mark it 2 and pop until the stack is empty. Marking neighbors when pushed prevents duplicate traversal. Accumulate bounds and area.
- Reject edge-clipped components, widths outside 10–110 pixels, implausible aspect or area, and missing midpoint edge evidence. Density equals green area divided by bounding-box area. The ambiguous interval above 0.45 and below 0.66 is skipped. At least 0.66 indicates selected, otherwise a retained outline indicates available.
- Require at least four boxes and at least four widths within the implementation's 22% median tolerance. Missing boxes are not proof that every seat sold. A different theme, zoom or antialiasing can defeat detection.

`matchingBox` expects exactly one box within 0.52 of its width and height along the respective axes. `groupHints` clusters measured centers into rows and suggests coordinates of plausible groups, without assigning seat identity. A flood fill could also use a queue for breadth-first search. An explicit stack avoids deep recursive calls. Optical character recognition alone would still have to associate text with seat state and position.

### Algorithm 3 · Reconcile the model and score the visual groups

`analyzeSeatMapWithGemini` checks task-specific consent, provider, model name, key, image format, age and geometry. Its prompt treats visible text as untrusted, asks for legible category and row evidence, forbids invented labels and requests normalized centers. It includes the original instruction, structured booking, previous selections and measured hints. The prompt requests a limited set of groups or specific labels. It does not ask for a full theater inventory.

`SeatMapVisionResultSchema` allows `available`, `sold`, `selected`, `blocked` and `unknown`. A seat has a row, integer 1–999, label, category, state, finite x and y in [0,1), confidence in [0,1] and evidence. `validateSeatMapVisionResult` checks duplicate rows, label consistency, number agreement, row membership and duplicate row-number identities. An unknown label can be retained as unknown. `validateSeatMapResultWithDiagnostics` can quarantine an inconsistent row in an otherwise structurally valid response, provided a usable row remains and no possible selected seat is discarded. A schema-invalid object does not get this recovery.

`chooseAdjacentSeats` in `E/ai/seat-map-vision.ts:578–635` carries out the following steps.

1. Normalize the category. Retain available seats in that tier with confidence at least 0.90. When local boxes exist require an available unique match and use its measured center.
2. Group by row, sort numerically and slide windows of the requested size. Each consecutive number must increase by one. With boxes, horizontal separation must be 0.8–1.6 box widths and vertical difference at most 0.35 box heights. Without boxes, horizontal separation must be positive and vertical drift below 0.6 times that separation.
3. Compute horizontal center from measured boxes if present, otherwise category layout. Compute vertical center from category layout. Midpoints use extrema. The score is `abs(groupX − centerX) + 0.18 × abs(groupY − centerY)`. Lower wins. Row ordering helps resolve equal scores. Center returns the leading visual group. Other preferences go through `preferredBlock`.
4. Require every target to belong to exactly one common visible region. Store a proposal containing dimensions, URL, observation ID, fingerprints, region, candidates and whether box verification is available.

**Worked score.** If the target center is (0.50, 0.50), a group centered at (0.51, 0.70) scores 0.046. A group at (0.55, 0.50) scores 0.050. The first wins under this formula. The 0.18 factor is a coded weight. No calibration study was found. A high confidence reported by a model is also not an empirically measured probability of correctness.

**Worked coordinate conversion.** A 2,000 × 1,200 image represents a 1,000 × 600 CSS viewport. A crop starts at (400, 200) and measures 800 × 400. A model point (0.25, 0.50) becomes image point (600, 400), normalized full-image point (0.30, 1/3), then CSS point (300, 200). `screenshotPointToViewport` computes separate scale factors for each axis. The actual code also tests bounds, clipping, region membership and the top element at that point.

### Authorization and the effect of one click

| Stage | Guard and implementation |
| --- | --- |
| Permission to analyze | Gemini configuration and per-task, provider-specific screenshot consent. Consent can be given at start or through a supported internal analysis command. |
| Permission to auto-select | `setSeatAuthorization` checks the current task ID, no pending gesture and matching consent. `SELECT_BEST_SEATS` is another explicit internal path for a task awaiting analysis. |
| Automatic proposal | `automaticSeatProposal` requires the approval state, box verification, exact ticket count and every candidate at least 0.95. The selection path also requires authorization. |
| Review first | A proposal can be reviewed without meeting the stricter automatic threshold. The UI sends the observation ID and image fingerprint. Without local boxes the code can use additional Gemini observations for verification. |
| Reconfirmation | `bookingStillMatches` checks seat route, date, pending time evidence, requested venue and price evidence if budgeted. The task-level auto flag adds strict header and ticket count requirements. A fresh capture must match the reviewed image and geometry. |
| Dispatch | `selectSeatMapPlan` checks target, category, confidence, distance from plan and the image immediately before dispatch. It writes `pendingSeatClick`. `performSeatPointerAction` checks URL, geometry, visible region and canvas hit. |
| After dispatch | `dispatchCanvasPointerClick` sends pointer and mouse events, ending with a click. A successful return proves dispatch only. Verify selected labels, previous selections, count and membership before clearing the pending marker. |
| Ambiguity | Stop if anything moves or evidence conflicts. A pending gesture preserves review context. Continue reconciles with two stable images 650 ms apart. A clear map can return to analysis, a partial group to approval, a complete group to price review. |

The local-box verification loop waits in 400 ms steps with a nominal 3.5-second deadline. The additional model path waits 900 ms before its separate check. The loop can observe a whole group selected by one gesture and skip already selected labels. A missing confirmation never authorizes blindly toggling the same seat again.

**Important scope distinction.** The special automatic-approval flag concerns visual proposals. The ordinary approved flow can select verified DOM seat buttons without a separate Gemini preview. The external dashboard cannot send the privileged automatic ID. That does not mean dashboard approval prevents every seat click.

### Defending “450 seats”

`test/best-seats-browser.test.mjs:13–43` builds a 960 × 540 canvas with row AA followed by A through N. That is 15 rows. Each inner loop runs from 1 through 30 inclusive, giving **15 × 30 = 450 drawn positions**. The fixture includes sold seats, offset sections and an aisle-like separation. Its 1.25 device scale exercises coordinate mapping. The number 450 used as a text position in the drawing code is unrelated to the seat count.

At lines 158–178 the provider is mocked with a **small subset** of reported rows. An inconsistent AA row can be isolated. The local image rejects unavailable evidence. Successful cases expect H15 and H16. The sold case expects only H15 to have received a click, and the late case checks that confirmation caused no second click. The fixture supports selection on a simulated 450-position map. It does not establish live accuracy, global optimality, a throughput benchmark or transcription of all 450 labels.

**Interview challenge.** Why is this a heuristic optimization? The solution ranks feasible windows within visible and recognized candidates using hand-chosen weights. An exhaustive optimizer would require complete, reliable inventory, an explicit objective and a proof over the full feasible set. A site-provided seat graph could represent aisles and irregular rows more faithfully if an authorized source were available.

<a id="ch-10"></a>

## 10 · Browser commands in the user's window

### Site launches and simple searches

**What and why.** These commands use ordinary Chrome tabs. They can retain an existing signed-in session without copying cookies into a managed browser. The extension receives a command and determines what operation it supports.

1. `E/shared/browser-command.ts:19` normalizes whitespace, enforces 500 characters and tries YouTube parsing first. Maps recognize Google, YouTube, English Wikipedia and MDN. Simple queries are encoded with `encodeURIComponent`. Requests for additional result selection can be left to the managed route.
2. `E/background/browser-command.ts:15` independently parses the instruction. Internal views can also use the launch directory or a validated public address. The external dashboard branch is narrower and derives its window from the sender.
3. A `Map<number, AbortController>` permits one browser command per window in this module. A panel request and any gesture-dependent permission request start early. Progress is stored under `taskpilot.browser.{windowId}`. The result sent to the dashboard avoids returning video titles or page content.
4. A normal tab creation reports the host. For YouTube, `runYouTube` can observe subsequent steps. Stop aborts pending work and leaves an opened tab under the user's control. `finally` removes the map entry.

**State model.** Browser status is an instruction, a message, a `busy` flag and optional `permissionTabId`. It moves from absent or prior result to busy, then finished, stopped, failed or waiting for permission with a resumable tab ID. These outcomes are encoded in the record outside the booking status union.

### YouTube selection and playback

`E/shared/youtube.ts:17` distinguishes a simple search, an explicit first/closest result and explicit play. A phrase naming YouTube normally creates a fresh tab in the current window. A contextual follow-up can reuse a currently active YouTube tab. The query is bounded to 180 characters. Search alone can open results without inspecting them. Selection or playback requests optional access.

- If denied, the worker leaves results open, records a permission tab ID and offers the panel's continuation. Resume checks that the original result tab is still active, has no pending navigation and exactly matches the requested search URL.
- `readVideos` checks origin, path and query, then collects up to 60 visible links while excluding several promotional containers. `selectVideo` validates individual watch IDs, strips permitted radio queue context by rebuilding the watch URL and avoids mixes. Song queries filter misleading types such as trailers.
- “First” chooses the first eligible link. Otherwise a compact exact title match or at least `ceil(0.75 × term count)` hits is required. A compact phrase bonus favors exactness. Two consecutive observations must agree on ID and label. The worker checks tab, window and URL again before navigation.
- `inspectPlayer` checks the expected individual video and excludes ad states. Opening without play can finish when the watch tab loads. Play requires observed non-ad playback time advancing by at least one second. A paused ready video can receive a play request. Browser policy can still require a manual click.
- `runYouTube` allows up to 35 result checks and 100 watch checks with 400 ms waits plus work. A tab switch, changed query, error or timeout is reported. These limits bound the number of loop iterations. Response times vary.

**Alternative and limit.** An official search API could return structured metadata but would change the integration and would not itself prove playback in the user's active tab. The present behavior depends on selectors, DOM visibility and browser permission. A good question is whether the server's closest-result threshold is also 75%. It is different, as shown in 12.

### Classroom lookup

**Entry.** `web/launch.ts:44–72` checks name length and allowed characters, recognizes several instruction forms and supports short follow-ups in context. `E/content/classroom-bridge.ts` advertises only the installed extension ID and version on the local dashboard. Despite the name, that three-line file never reads the course list.

1. `E/background/classroom.ts:104` owns a separate per-window controller and `course.{windowId}` status. `navigateCourse` prefers the active Classroom tab, then a recent home, then another recent Classroom tab. It preserves the numbered account prefix when constructing a new home route.
2. A home can include `/h/st` and `/u/2/h/st`. If sign-in redirects to the Google account origin, report manual sign-in and keep checking. The main loop has up to 180 half-second waits. Other work and earlier exits affect elapsed time.
3. `chrome.scripting.executeScript` runs `inspectCourses` with the exact expected URL. The injected function reads visible same-origin course links and accessible labels, rejects unrelated routes, respects a known account and deduplicates by course ID.
4. Unicode normalization and word tokenization give literal whole-token phrases score 2. Supported initials in either direction score 1. Thus a title containing the token CN outranks a class from which CN can merely be inferred.
5. The signature is the sorted matching IDs. The counter starts at zero for a new signature and must reach two repeats, normally three matching scans, followed by another inspection. A unique match opens the route and checks the final ID. Up to 30 additional half-second checks verify navigation.
6. Ties render a chooser inside Classroom using DOM elements with `textContent`. When no match exists and classes are visible, the chooser can appear after 12 scans, or 3 for the list-all request. An empty-result loop can stop after 40 scans. The panel can identify navigation to an offered choice from session status.

**State and limit.** The stored record includes course, steps, busy, tab ID and possible choice URLs. The injected function can report waiting, observed or choose. Worker completion, error and cancellation end the busy phase. No assignment contents or course collection is passed to Gemini by this implementation. Course names and destination links can be sensitive session data. A supported API with appropriate account authorization would be less dependent on markup but require a different consent model.

### Dashboard launch and Windows confirmation

`web/open-command.ts` recognizes syntactically valid HTTPS destinations and separates common open commands from multi-step requests. `publicAddress` preserves path case and query. `launchTarget` has a fixed app directory and a more limited domain pattern. For unknown names the dashboard can look up an installed app, present a search link or remember a user-approved website's HTTPS origin under `taskpilot.site.{lowercase name}`. The user can forget it. A saved homepage drops the original path, query and fragment.

A known directory launch can reserve `about:blank` during the user click. The dashboard clears `opener` and remembers the expected URL. A `Destination` event must match that URL before `location.replace`. A blocked tab gets a fallback link. A literal URL or plain Classroom homepage can take a direct path that never calls MCP.

`A/windows.ts` wraps `execFile` with `promisify`. It validates a display name up to 80 characters, expands aliases such as Calculator and passes the name as data to a fixed PowerShell program. On Windows, lookup uses Start menu entries and returns up to eight names. The socket accepts only a previous choice, consumes that list and requests a fresh unique match, supported app identifier and matching AppsFolder entry. A Windows Forms dialog requires confirmation before the shell verb. The UI waits up to 15 or 65 seconds for acknowledgment. The corresponding child-process timeouts are 12 or 60 seconds.

**State and limits.** Lookup → choose destination → waiting for Windows → launch requested or stopped. Unsupported platforms can return an empty list. A disconnect aborts the desktop request. The separate agent stop event closes the managed browsing session. The code does not verify what an installed app displays. An arbitrary shell command would expand authority unnecessarily. A smaller curated app list would be easier to audit but less flexible.

<a id="ch-11"></a>

## 11 · Node.js, Express and Socket.IO in detail

### From server startup to a message

**Fundamentals.** A backend is a program that receives requests and coordinates work. Node.js supplies JavaScript execution plus networking, file, timer and process APIs. Express composes HTTP request handlers called middleware. Socket.IO provides event-based communication over a maintained connection, with transport negotiation, acknowledgments and reconnection support. Socket.IO uses its own protocol on top of Engine.IO. It is distinct from a raw WebSocket endpoint. [Socket.IO transports](https://socket.io/docs/v4/how-it-works/)

```ts
const app = express();
app.use("/demo", express.static("demo"));
const server = createServer(app);
const webAppOrigin = "http://127.0.0.1:5173";
```

These lines are from `server/index.ts:6–10`. Create an Express application. Mount static middleware under `/demo`. Wrap the application in a Node HTTP server. Define the permitted dashboard origin. The subsequent `new Server(server, ...)` attaches Socket.IO with a CORS origin and a matching `allowRequest` check. `server.listen` binds `127.0.0.1:3001`. The Vite dashboard is a separate process bound to `127.0.0.1:5173`.

An **origin** combines scheme, host and port. These two ports are different origins. A **socket** here is a logical event connection. An **acknowledgment** is a reply callback for a particular event. A **timeout** stops waiting. It cannot undo a browser operation. The only explicit Express mount found is static `/demo`. Socket.IO handles its own transport endpoint, conventionally `/socket.io/`. There are no application `POST /book`, `/login` or `/tasks` REST routes in this entry point.

### Event contract

| Direction and name | Data | Server or client behavior |
| --- | --- | --- |
| Dashboard → server `task-command` | `{requestId, message}` | Validate shape, type and bounds. Reject duplicate outstanding ID on that socket. Start 120-second timer. |
| Server → same dashboard `extension-command` | Same ID and message | Page forwards to installed extension using its stored extension ID. |
| Dashboard → server `extension-result` | `{requestId, response}` | Validate success/error envelope, require outstanding ID, clear timer and delete entry. |
| Server → dashboard `task-command-result` | ID and checked response or timeout error | Apply only when client pending map contains ID. A late unknown result is ignored. |
| Dashboard → server `agent:start` | One instruction string | Ignore active, empty, non-string or over-500-character requests. Resolve launch or plan a browser operation. |
| Server → dashboard `agent:update` | Status, message and possibly URL, title or result titles | `Running` appends activity. `Destination` resolves reserved tab. `Verified` supplies result evidence. `Stopped` reports trouble or cancellation. |
| Dashboard → server `agent:stop` | No payload needed | Abort active managed run, close browser and emit stopped. |
| Dashboard ↔ server `apps:lookup` | Display name and ack | Save validated matches for this socket or report lookup failure. |
| Dashboard ↔ server `apps:open` | Previous choice and ack | Consume choice list, invoke Windows confirmation and report requested or error. |
| Socket disconnect | Lifecycle event | Clear relay timers and entries, abort desktop request, stop managed run and close browser. The independently stored extension task can survive. |

**Where validation happens.** `isRecord` excludes arrays and null. `isCommand` restricts the command set, checks exact allowed fields and string lengths such as 2,000 for instruction, 500 for answer and 2,048 for option ID. Request IDs are bounded to 100. `isExtensionResponse` checks top-level keys, `ok` and some nested record shapes. It does not deeply validate every booking field. The external worker then has its own sender check and Zod input schemas.

**Why a map works.** `outstanding` maps each ID to its timeout handle. Two different requests can complete out of order without mixing their replies. A malformed response is ignored and the original timer can expire. Clearing a socket removes outstanding entries. The map correlates outstanding requests only. A repeated request with a new ID or after removal is a separate command. A timed-out task must be checked before another action is sent.

### Session ownership and concurrency

`A/session.ts:9` creates a closure per connection. A closure is a function plus the variables it retains. Here those include `active`, `browser`, `desktop` and `choices`. Two sockets therefore have separate state. Within one socket a second active managed run is ignored. The desktop workflow has a separate busy guard. The extension has its own scope again.

1. On start, close a previous retained browser. Create an `AbortController` and a 90-second timer tied to this exact controller.
2. For recognized launch targets call `resolveLaunch`. For unsupported app access report a limitation. Otherwise obtain a validated plan before launching.
3. Launch `chromium.launch({headless:false})`. If the run was cancelled during launch, close that instance. Create a page with service workers blocked and downloads disabled. These are site service workers in the managed context, distinct from the extension's worker.
4. Run the selected browser capability. Emit `Verified` only after result validation. On a non-cancelled error, choose a limited error string or a generic message and close the session.
5. Clear the timer in `finally`. Reset `active` only if the controller is still the same run. Success leaves the managed browser available for inspection until Stop, a subsequent run or disconnect.

**Async model.** While a promise waits on a browser or the network, the event loop can handle another event. Synchronous JavaScript in the same event loop is serialized, but an `await` creates an interleaving point. A stale completion can overwrite a later state unless the code rechecks identity. A large synchronous pixel scan can delay other callbacks in its execution context. The actual browser processes and Windows child processes have separate execution resources.

**Alternative and interview question.** HTTP endpoints plus polling could simplify request accounting, while WebSockets or server-sent events could handle progress. Socket.IO supplies events and acknowledgments but requires lifecycle cleanup. What happens if the network reply disappears after the action succeeds? Correlation detects a missing result. Site re-observation is still necessary to learn the effect.

<a id="ch-12"></a>

## 12 · The managed agent, MCP and Playwright

### One bounded plan

**What and why.** A plan is a small data object stating an authorized operation. A language model can help extract that object. Host code owns the allowed operation vocabulary, original request, browser and verification. `A/planner.ts:4–22` contains a fixed site directory and a strict Zod discriminated union.

| Plan action | Sites and fields | Additional evidence |
| --- | --- | --- |
| `open` | YouTube, Google, English Wikipedia or MDN | Recognized homepage instruction |
| `search` | Same four sites plus trimmed literal query of 1–180 characters | Site and query must occur in the instruction |
| `follow` | YouTube, Wikipedia or MDN, query and `first` or `closest` | Explicit compatible result-opening instruction |
| `play` | YouTube, query and closest selection | Explicit play phrase and consistency with quoted text |
| `unsupported` | Rejection sentinel | No tool execution |

`explicitPlan` tries common open, quoted playback and search forms first. Unrecognized wording can go to Gemini via `requestModelJson`. The prompt requests one public operation and rejects sensitive, private, purchasing or sending tasks. The reply is JSON-decoded before `parsePlan` checks schema, requested site, literal query and selection wording. A valid-looking unsupported plan fails before browser launch.

**Example to explain.** Given “Search MDN for Array and open the first result”, a plan with `selection:"closest"` is structurally valid but semantically inconsistent. A plan with a new URL field violates the strict shape. A query equal to part of a longer phrase may satisfy a substring check, so literal inclusion alone does not prove exact intent. The prompt and guards reduce risk without solving general natural-language understanding.

### MCP from fundamentals

The Model Context Protocol defines a structured way for a host application to use capabilities offered by a server. A client discovers named tools with input descriptions and calls one with structured arguments. The protocol's data layer uses JSON-RPC. A transport moves these messages. Here both endpoints are created inside the same Node process. Gemini never talks directly to an external MCP server. [MCP architecture](https://modelcontextprotocol.io/docs/learn/architecture)

**Count carefully.** `A/mcp.ts:38–76` defines **four browser tool names** and **one directory tool name**. The directory and browser servers are instantiated for different calls. The browser server registers the four names in a loop. Only the selected operation is authorized for execution.

| Tool | Inputs and handler | Result proof |
| --- | --- | --- |
| `resolve_homepage` | Instruction up to 500 characters → `launchTarget` | Name and URL must match independently computed values |
| `browser_open` | Validated open plan → `browse` | Permitted homepage, title and body |
| `browser_search` | Search plan → field fill and submit | Query plus result labels, or eligible direct Wikipedia heading |
| `browser_follow` | Follow plan → search and open a selected link | Stable eligible link, destination and heading checks |
| `browser_play` | YouTube plan → selected result and `verifyPlayback` | Expected video ID and non-ad time progress |

A condensed version of `invoke` follows. Input validation and error checks are omitted in this excerpt and described immediately below.

```ts
const [local, remote] = InMemoryTransport.createLinkedPair();
await server.connect(remote);
await client.connect(local);
const { tools } = await client.listTools();
const result = await client.callTool(
  { name, arguments: args }, undefined, { signal, timeout: 85000 }
);
```

1. The pair links two transport endpoints. Connect server and client for discovery. No additional port or remote registration is required.
2. Verify that the requested name exists and its input schema is an object. Check the abort signal before expensive work.
3. For a browser operation the handler parses `input.plan` again. It requires the candidate action to equal the handler's action and the previously authorized action. It compares serialized parsed plans. This equality guard compares normalized objects without signing them.
4. Only then does the handler call the supplied `execute` callback, closed over the session page. Browser errors are retained so the host can report the underlying failure. The MCP call has an 85-second timeout within the session's 90-second budget.
5. Results are JSON strings inside MCP text content. Reject an error or non-text first block, parse JSON, then use a strict result schema. Browser output contains a title, a URL and at most five result strings. Both endpoints close via `Promise.allSettled` in `finally`.

**Why use this over direct calls?** A direct function would use less setup and avoid serialization. MCP supplies explicit tool contracts and discovery, making the integration boundary easier to discuss and test. An in-memory server is not a separate security process. The current implementation does not advertise third-party tools, expose MCP over HTTP or implement open-ended replanning.

### Browser execution and result ranking

`A/browser.ts:browse` installs context routing for intercepted navigation requests, closes popups and opens a fixed origin. `permitted` checks the origin, credentials in URLs and selected sensitive paths. `observe` rechecks the URL, access signals and visible password or one-time-code inputs. It reads visible body text and a shortened redacted title. It does not send the page body back to the planner.

1. **Homepage.** Require a successful navigation. For an open plan, wait for text, title, stable URL and an accepted home path. MDN can have a locale path. A DOMContentLoaded event alone is insufficient.
2. **Search.** Locate a visible search-like field, verify type and enabled state and, if it has a form, require GET and the expected origin. Fill the literal phrase and recheck value and URL. Use a unique supported button with compatible form attributes where appropriate, otherwise press Enter.
3. **Results.** Up to 20 result iterations wait 500 ms each plus work. Inspect URL query fields `q`, `search` or `search_query` and require page change. A matching direct Wikipedia article heading is a special success path. `readResults` collects up to 60 visible link candidates, truncates labels, deduplicates and constructs permitted destinations.
4. **Destination rules.** `contentUrl` accepts individual YouTube watch IDs, ordinary English Wikipedia article paths and locale-prefixed MDN docs. Google is search-only for this path. A label can count for search evidence even when its link is ineligible for following.
5. **Ranking.** `chooseResult` returns the first eligible link on request. For closest, tokenize normalized Unicode words, fold a few plural forms and favor an exact phrase. Otherwise require at least half the unique query terms rounded up, with at least one. Sort by exactness then hit count. Page order resolves equal comparisons. A song request has additional title checks.
6. **Revalidation.** With no candidate the code may scroll twice. Before opening it waits 250 ms and reads candidates again. A changed destination, label or source URL permits two reselections. Another change fails. The final page must have a compatible canonical destination and visible H1, with specific normalized equality or prefix checks.
7. **Playback.** `A/playback.ts` checks the video ID, ad state, readiness, errors and time in up to 60 half-second iterations. It may click one visible play button. Time must advance by one second outside ads. It cannot establish sound output.

**Failure and alternative.** Browser automation works across ordinary public HTML without provider-specific search SDKs, but localization or changing page controls can prevent validation. An API integration could reduce markup coupling and would still need authorization and result verification. General model-generated JavaScript would provide more flexibility with far broader authority. A likely design question is how to add another site. Extend the site union, intent checks, search and result rules, verification and fixtures together. Adding only a domain would leave the action contract incomplete.

<a id="ch-13"></a>

## 13 · Storage, security, failure and recovery

### What lives where

**Data lifecycle.** Serialization turns structured values into a form that can be stored or transferred. JSON represents objects, arrays, strings, numbers, booleans and null. Functions and DOM nodes do not travel as live objects. TaskPilot passes normalized metadata and reconstructs evidence by reading the page again.

| Location | Shape and purpose | Lifetime and privacy concern |
| --- | --- | --- |
| `chrome.storage.local` · `taskpilot.settings` | `ExtensionSettings` holds provider, per-provider keys, model, defaults and usage | Persists locally across worker restarts. Keys are sensitive. A blank key during save preserves the old value. |
| `chrome.storage.local` · `taskpilot.currentTask` | One `TaskState` with instruction, UUID, request, status, activity, decisions, pending steps, optional tab ID, price and proposal | Replaced when a new task starts. Cancel records its status. No separate history table or automatic retention period found. |
| `chrome.storage.session` | `taskpilot.panel.{windowId}`, `taskpilot.browser.{windowId}`, `course.{windowId}` | Transient extension-session status. May include commands, course references or titles. The panel request is consumed. |
| Worker RAM | Preparation controller, tab guard, browser and course controllers, `seatPreview` | Lost on worker termination. Proposal metadata can remain in local storage. |
| Content-script RAM | Latest control references, city selection metadata, document ID, observation sequence | Document-specific. Re-navigation invalidates elements. |
| Dashboard `sessionStorage` | `taskpilot-extension-id` | Tied to the dashboard page session. A URL parameter can prefill the field. Connect validates the ID before use. |
| Dashboard `localStorage` | `taskpilot.site.{name}` → saved website origin with slash | Persists until forgotten or browser data is cleared. A user-entered nickname can disclose interests. |
| Node process | Outstanding command maps, socket-scoped controllers, choices, browser handle | Volatile. Disconnect cleans up server-owned resources. No durable server queue. |
| Managed browser | New page and isolated context via `Browser.newPage` | Transient browser state. Older `server/browser.ts` instead describes a persistent profile. |
| Environment and files | Server configuration, optional local fixtures, generated extension bundles | Keep real configuration, profile, local data, dumps and logs out of shared artifacts. |

`E/storage/storage.ts:15–58` migrates a legacy single key into the provider map, chooses a compatible model or default, validates booking defaults and normalizes usage. `publicSettings` returns configured booleans instead of key values. `readTask` sanitizes some older key-like fragments in instruction, step, error, question and activity and can rewrite sanitized data. `normalizeStoredTask` supplies the adapter and denied consent fallback. `AgentTaskCoreSchema` checks common fields and passes other properties through. Its `status` is a bounded string. The full 15-state union is a TypeScript restriction. Nested booking fields and transitions are not exhaustively checked on reload.

**Schema walkthrough.** `BookingRequest` has movie, city, location, cinema, language, format, date, time range, ticket count, seat category, position and maximum total. Dates are calendar strings. `createdAt`, observations, consent and activity use timestamps. `bookingWait.until` is an epoch deadline. Decisions contain a label, reason, whether the choice was automatic and a timestamp. `PriceBreakdown` distinguishes a known ticket price from fees, taxes, other fees and total. Null means unknown, never free.

**Outbound data.** Text extraction sends an instruction and configured prompt context. Visual requests include the crop, request, previous selections and optional target labels. The public planner sends the instruction when local parsing declines. Search sites receive the search phrase. The dashboard booking relay carries task instructions and responses through Node even though the extension can run independently. `GET_STATE` can expose task details including proposal metadata to the authorized local app. A private preview image is a separate internal operation. Usage counters track selected successful parsing and analysis results. Provider tests, failed attempts and some verification requests do not flow through the same accounting. Do not treat the counters as an invoice.

### Threat model and defensible statements

**Threat model** means identifying valuable data, who could influence it, which boundary they cross, what the program checks and what risk remains. Authentication asks who a caller is. Authorization asks what this caller can do. Validation asks whether a request is well formed and consistent with the allowed action. Consent expresses a user's decision. None of those checks can replace all the others.

| Asset or boundary | Existing control | Residual risk and proposed improvement |
| --- | --- | --- |
| Provider credentials | Per-provider storage, public projection, selected redaction, `TRUSTED_CONTEXTS` on install and startup | Extension storage is sensitive. Trusted code still has access. Add explicit clear/rotate controls, minimize lifetime and verify access configuration on recovery. |
| Dashboard → extension | Manifest matches, sender origin, strict external commands and narrower privileged surfaces | Origin is not a user login. A compromised permitted page can exercise allowed commands. Consider session pairing and per-action confirmation for sensitive changes. |
| Dashboard → Node | Loopback binding, CORS, `allowRequest` origin check and input guards | No independent authenticated user session or broad rate-control layer was found. Keep the local scope. Add identity, quotas and auditing before a shared deployment. |
| Page → content script → worker | Isolated world, bounded observation, URL checks, control reinspection, sensitive-field and restriction logic | DOM text and layout can be misleading. Prefer multiple independent signals and decline ambiguous actions. |
| Model → action | Constrained schemas, literal checks, local ranking, manual approval, proposal fingerprints | Valid JSON can be wrong. Prompt instructions are not enforcement. Add regression cases for invented fields and contradictory evidence. |
| Screenshot boundary | Separate consent, Gemini-only analysis, fixed route and active-tab checks, crop, transient preview | A rectangle can contain unexpected labels or overlays. Provide a pre-send crop review and retain minimal metadata. |
| Managed browser | Defined origins, navigation interception, popup closure, downloads disabled, final checks | Navigation filtering is not a complete network sandbox. Subresources and redirects require separate controls in a hosted design. |
| Windows launch | Constrained display name, fixed program, previous match, fresh ID check and confirmation | Only a launch request is known. Keep this capability local or disable it for shared deployments. |
| Purchase and sign-in | Explicit approval, sensitive-field checks, manual login and payment handoff | Keyword and route checks can miss unusual or localized controls. Keep the final decision manual. |
| Fixtures and diagnostics | Development-only export and text/URL cleanup | Names, path segments and visual data can remain. Use synthetic fixtures, inspect locally and share only reviewed sanitized material. |

[Chrome extension security guidance](https://developer.chrome.com/docs/extensions/develop/security-privacy/stay-secure) and [Chrome storage access controls](https://developer.chrome.com/docs/extensions/reference/api/storage) explain the platform boundaries. The controls above come from `message-security.ts`, `service-worker.ts`, `content.ts`, `storage.ts`, `server/index.ts` and `A/browser.ts`. This is a source review and fixture exercise. No live security assessment, financial transaction or external account access is claimed.

### Failure playbook

| Symptom | First evidence to inspect | Existing behavior and next safe step |
| --- | --- | --- |
| 503 or intermittent connection | Provider classification and parsing activity | Limited retries followed by local booking preparation where supported. Review recovered fields. |
| Authentication rejected | Selected provider and configured indicator | Configuration error. Correct through settings. Never capture a key in a demo. |
| “Waiting” after popup closes | Worker status, task ID and last saved phase | Reopen the panel. Check whether a tab update or a supported Continue can reobserve. A lost timer may require a new task after review. |
| Empty extension view | Built HTML, bundle availability and worker registration | Load the generated package, reload the extension and refresh old tabs. |
| Dashboard disconnected | Loopback host and port, relay status, extension ID | Restore the appropriate local services. Reconnect and read state before repeating a command. |
| City picker appears stuck | Header, route key, picker input, document ID and wait phase | One exact search fallback. Conflicting evidence requires manual verification. |
| User sees a similar film | Parsed title, event IDs, route and language | Exact matching rejects sequels. Multiple events prompt a choice. |
| Slider value disagrees with summary | Popup selection signals vs stale edit button | Wait for unique evidence. A conflict should not be guessed away. |
| Aisle or sold second seat | Current local boxes, planned labels, last confirmed selection | Stop further gestures and preserve the first confirmed effect for human review. |
| Blank or tiny canvas crop | Visibility, tab identity, crop report and provider consent | Keep the map visible, check permission, recapture and review. Do not replay an uncertain click. |
| Playback cannot be verified | Selected watch ID, active tab, ready state and progress | A user can press Play. Opening the correct URL alone is insufficient. |
| Classroom tie or login | Account prefix, visible course labels, matching signature | Sign in manually or choose a course in the page. No automatic handling of credentials. |
| Browser agent never completes | Current step, socket status, MCP and session deadlines | A stopped session closes resources. Review the command before starting a new session. |
| Blocked site or queue | Restriction flag and task status | Stop automation. Respect access restrictions and applicable site rules. |

<a id="ch-14"></a>

## 14 · Computer science, trade-offs and scaling

### Concepts connected to actual code

| Concept in simple terms | Concrete implementation | Deeper point |
| --- | --- | --- |
| Object-oriented design groups related state and methods | `server/browser.ts:BrowserTabManager<T>`, `AppErrorBoundary`, `ModelUnavailable extends Error` | Generics allow a tab implementation or a mock satisfying an interface. The older tab manager is separate from the live agent. |
| Structural typing describes required members | `TaskAdapter` and `SeatSetupTransitionDependencies` | Test doubles can implement only the required operations. Interfaces disappear at runtime. |
| Functional decomposition separates calculations from effects | `parseSeatPosition`, `chooseResult`, `parsePlan` vs `browse` | Pure transformations are easier to exercise with fixed inputs. Some helpers read clocks and need time-aware fixtures. |
| Adapter wraps one implementation behind a common interface | `E/background/task-adapters.ts` maps BookMyShow handlers | A registry enables another adapter in principle. Several types, routes and UI assumptions remain BookMyShow-specific. |
| Observer and event-driven programming | Storage change listeners, socket events, tab completion, speech callbacks | Listeners need cleanup or repeated renders can cause duplicate responses. |
| Command pattern carries an operation as data | `ExtensionMessage`, `BrowserAction`, `planSchema` | Validate the variant before interpreting its fields. A validated command still requires authorization. |
| Dependency injection supplies external work as arguments | `requestModelJson` accepts fetcher and wait, `clickSeatSetupContinueOnce` accepts click/inspect/wait, `runBrowserTool` accepts execute | Deterministic tests can replace provider, clock and browser effects without changing core decisions. |
| Maps, sets and weak references | Row maps, outstanding timers, distinct labels, `citiesBeforeSearch` WeakMap | Keyed lookup avoids many repeated scans. Weak keys do not alone keep detached DOM elements alive. |
| Search and ordering | Connected-component traversal, sliding windows, stable sorting, candidate scoring | Each transforms data differently. Eligibility comes before ranking. |
| Operating-system resources | Node server, Chromium processes, PowerShell child and browser profiles | Explicit close, timeouts and abort signals limit resource leaks. Process isolation differs from a JavaScript closure. |
| Networking | HTTPS provider calls, HTTP static middleware, Socket.IO and extension messaging | The extension message bus is browser IPC. MCP here is in-process. Neither requires an additional public HTTP server. |
| Consistency | Fingerprints, task IDs, pending labels and fresh reads | A check-then-act race remains possible between the last read and dispatch. A browser operation is not a database transaction. |

### Complexity without invented performance numbers

Let `n` be candidate controls, `k` tickets, `b` measured boxes, `p` pixels, `s` reported seats, `r` result titles and `q` query terms. Treat ordinary hash-table lookup as expected constant time and string comparisons as bounded only when the relevant field is bounded.

| Work | Approximate cost | Qualification |
| --- | --- | --- |
| Pixel mask and iterative component search | O(p) time and O(p) auxiliary memory before box sorting | Every pixel is inspected and a marked pixel is pushed at most once. Sorting retained widths adds O(b log b). |
| DOM grouping, windows and sorting | O(n log n) sorting plus O(n × k²) in a worst-case required-label check | Each block is copied and checked. Up to k required labels can each scan k items. k is capped at 10 in current input paths. Candidate arrays use O(nk) space. |
| Visual candidates | Initial box association O(s × b), with up to O(s × k × b) for repeated window checks | `matchingBox` filters the full box array. Group sorting and repeated midpoint calculations add work. A simple O(n) description misses these scans. |
| Listing times | Filtering O(n) plus sorting up to O(n log n) | A one-pass minimum and tie tracker could work if the ordered list were unnecessary. |
| Result ranking | Roughly O(r × q) term comparisons plus O(r log r) ranking and text normalization | Title length and substring work also matter. Link extraction is capped at 60 in the relevant routines. |
| Storage refresh | Serialization and copying grow with the saved object | Activity is normally capped at 150. Decision records, proposals and UI refresh costs also matter. |
| Dashboard idle checks | One request per 1.5 seconds per connected, configured dashboard, about 40 per minute | A rate derived from the interval. Scheduling and connectivity affect actual counts. |

**Memory illustration.** A decoded 1,920 × 1,080 RGBA frame uses 8,294,400 raw bytes. One mask for that frame would use 2,073,600 additional bytes. Canvas surfaces, decoded bitmap, PNG data, base64, arrays and JS object overhead add to the peak. Actual crop size varies. Base64 represents three bytes as four characters before padding. A heap profile would be needed to establish actual memory use.

### Where time and capacity go

A first-order latency model is parse time + approval time + page loads + observation waits + optional provider calls + verification. Human approval can dominate. Repeated DOM scans can cause layout work, repeated screenshots cost encoding and hashing time, and visual model calls can add network latency. `adjustSeatMap` has bounded scroll/zoom stages. Those adjustments can disrupt the view, so zoom restoration matters.

There is one stored extension booking, separate per-window controller maps for browser and course commands and one active managed run per socket. Those scopes are independent. A server with many sockets can launch many browsers. A second server instance would not share socket-local maps. Merely adding machines would neither coordinate jobs nor make the local Windows workflow safe for multi-user hosting.

**Proposed improvements, in priority order**

1. Add a versioned task envelope, validated migration and a serialized writer. Test cancellation between each read, action and save. Require fresh evidence before any interrupted operation resumes.
2. Add a recovery screen for interrupted preparation, missing tabs and lost previews. Record an action ID and expected outcome. Treat unknown effects as requiring reconciliation.
3. Separate site observation, transition decisions and effect execution into smaller modules around `advanceTask`. Preserve the existing behavior with fixture tests before refactoring.
4. Index visual boxes spatially if profiling shows matching costs dominate. Validate against varied zoom, colors, aisle shapes, unknown labels and partial maps. Measure false-positive selection separately from successful completion.
5. Replace unnecessary dashboard polling with a scoped update channel and a reconnect snapshot. Apply bounded concurrency, cancellation, queue limits and per-session resource quotas for any shared agent service.
6. Before any hosted version, separate browser session authority, authenticated users, provider secrets and local desktop capabilities. Design retention limits and redacted observability. No hosted deployment is evidenced here.

**How to measure honestly.** On a fixed set of synthetic pages, record the fixture version, hardware, browser build, repetitions, cold/warm runs, median and p95 latency, intervention counts, incorrect actions and provider calls. Compare two approaches on identical inputs. Report page-level success separately from extraction accuracy. No such production benchmark was supplied.

<a id="ch-15"></a>

## 15 · Installation, tests, debugging and reproducibility

### Build the extension

Prerequisites are Node.js meeting `package.json`'s `>=22.13` engine, npm, a compatible browser and the repository files. The observed environment used Node 26.14.0 and npm 11.6.2. A Playwright Chromium installation is needed for browser fixtures and managed browsing. An ordinary extension-only session does not launch Playwright.

```powershell
node --version
npm --version
npm install
npx playwright install chromium
npm run typecheck
npm run build
npm test
```

Use a fresh development checkout for those commands. `npm ci` is a reproducible alternative where the lockfile and package manifest agree and replacing the installed dependency tree is intended. `npm test` triggers `pretest` and therefore builds again. The first Vite pass empties its configured output directory. To preserve an existing distribution during validation, use a fresh output path in a separate PowerShell session.

```powershell
$env:TASKPILOT_BUILD_OUT_DIR = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString("N"))
npm test
```

Never select an existing folder with unrelated files as build output. The default package is `dist/`. Some supplemental tests use `dist` directly, even when a separate output variable exists. Use a freshly built matching default distribution for those tests. During this review all ten outputs of the isolated build compared byte-for-byte equal to their counterparts in the existing distribution.

1. Open `chrome://extensions`, enable Developer mode and load the generated extension directory unpacked. Choose the directory containing the built `manifest.json` and compiled assets. The source HTML references unbundled TSX.
2. Reload the extension after rebuilding and refresh existing target pages. Open the popup or live side panel. Try local request preparation without a provider. Stop at the review screen for a safe initial demo.
3. When provider-backed behavior is needed, use extension Settings to choose the provider and a supported model and configure access privately. Save and use the connection test. Visual analysis requires Gemini and task-specific consent. Speech and YouTube access are separate prompts.
4. For development diagnostics, `npm run build:extension:dev` sets Vite's development mode. On an eligible test map use the side panel's snapshot command. `E/content/snapshot-dump.ts` removes selected elements, sensitive values and identifying patterns. Review output locally. Return to a production build afterward.

### Local services and configuration

```powershell
npm run dev
```

The `concurrently` script starts `dev:server` via tsx and `dev:web` via Vite. Open `http://127.0.0.1:5173`. The Express process serves the small demo under `http://127.0.0.1:3001/demo/`. `web/main.jsx` connects to port 3001. For dashboard movie relay, enter the installed extension's ID and connect. The browser assistant discovers the connector via document dataset attributes after refresh. Managed searches use a separate visible Chromium session. The Windows launcher `start.bat` can create local configuration from the example, open an editor, install dependencies and Chromium, open the dashboard and start development. It does not build and install the extension for you.

| Name | Where used | Correct interpretation |
| --- | --- | --- |
| `GEMINI_API_KEY` | `A/planner.ts` and older `server/ai.ts` | Local server model access. Keep it private. Local explicit commands can avoid a provider call. |
| `GEMINI_MODEL` | Same two helpers | Optional server model override. Extension choices live in Chrome storage. |
| `ALLOWED_HOSTS` | Older `server/browser.ts` | Comma-separated legacy host scope. The managed planner uses its own predefined sites. |
| `START_URL`, `TIMEZONE`, `BROWSER_MODE` | Names in `.env.example` | No matching active process-environment read found in the reviewed application paths. Extension timezone is a stored setting. |
| `TASKPILOT_BUILD_OUT_DIR` | Both Vite configurations, manifest and selected browser fixtures | Overrides output location. Treat as a build setting. |
| `BROWSER_CHANNEL` | `test/booking-browser.test.mjs:322` | Test channel override for cases otherwise using msedge. This review selected chromium. |
| `TASKPILOT_APP_NAME` and `TASKPILOT_APP_ACTION` | `A/windows.ts` | Internal child environment data. They are not user setup fields. |

The server's `--env-file-if-exists=.env` permits a missing configuration file. Keep provider secrets away from client bundles and documentation. `.gitignore` excludes `.env`, local data and the legacy browser profile, among other paths. A debug log should still be reviewed separately before sharing. No store release, live production service, CI deployment or signed distribution was verified.

### Executed test evidence

**Observed on this working tree.** Both TypeScript configurations passed. The build succeeded. All 25 test files were exercised in four non-overlapping groups. Node's reported counts include nested test entries as well as their parent tests. This count measures passing runner entries. Feature and line coverage require other evidence.

| Group | Files | Passed | Failed | Evidence boundary |
| --- | --- | --- | --- | --- |
| `npm test` including pretest build | 15 | 128 | 0 | Safety, extension logic, schema, manifest and browser-assisted snapshot tests |
| MCP, managed agent, follow and open-command | 4 | 15 | 0 | In-memory tools and intercepted public browser fixtures |
| Classroom browser | 1 | 13 | 0 | Local Vite dashboard, simulated Classroom routes and nested course cases |
| Booking, best seats, seat popup, browser panel and voice | 5 | 36 | 0 | Built extension, synthetic pages, mocked speech and model responses |
| **Combined** | **25** | **192** | **0** | **128 + 15 + 13 + 36** |

Each completed group reported zero skipped, cancelled or todo entries. Initial sandbox process/path failures were environmental and were rerun successfully. The Classroom group used a temporary local Vite server on the dashboard port. The browser-only group ran sequentially with the Chromium channel override. No live provider, real booking, payment, personal Classroom account or native Windows application launch was exercised. No statement, branch or function coverage percentage was collected.

**Reproduce the additional groups** from the project root with a matching built `dist`. Start `npm run dev:web` in a separate terminal for the Classroom group. The other listed browser suites supply their own fixtures. These are long commands split with PowerShell line continuations.

```powershell
node --import tsx --test test/agent-mcp.test.ts test/browser-agent.test.ts `
  test/browser-follow.test.ts test/open-command.test.ts

node --test test/classroom-browser.test.mjs

$env:BROWSER_CHANNEL = "chromium"
node --import tsx --test --test-concurrency=1 test/booking-browser.test.mjs `
  test/best-seats-browser.test.mjs test/seat-popup-browser.test.mjs `
  test/browser-panel.test.mjs test/voice-browser.test.mjs
```

These files include loops that generate cases and `t.test` calls. Counting the number of textual `test(` occurrences cannot reproduce the observed total. A test count may change with the revision. The default npm script names its files explicitly. It is not a wildcard over the complete test folder.

### A systematic debugging workflow

1. Identify the route and reproduction input. Record the expected status, actual status and last safe observation. Use synthetic content. Do not print keys, profile contents or full provider payloads.
2. For extension failures, inspect the correct popup or panel console and the service worker from the extensions page. Check worker registration, current task status, tab identity and consent indicators. Avoid expanding sensitive settings in screen shares.
3. In the page developer tools inspect the rendered element, text, role, selection, visibility and surrounding region. Compare with the content script's observation. Verify which document and tab produced it.
4. For a relay problem, follow one request ID through the four events. For a managed browser problem, read the last progress update and separate planner rejection, tool failure, browser observation and destination verification.
5. Reduce a failing page to a synthetic fixture. Replace network responses, speech events or timers using the injection points in the tests. Add a positive assertion and a negative assertion such as “no second gesture.”
6. Re-run the targeted file, both type checks, the build and relevant integration groups. Check the loaded extension version and reload after changes.

**Tests still worth adding.** Kill the worker at each pending marker, interleave two UI commands with cancellation, exercise stale external replies, migrate malformed task fields, simulate competing settings writes, vary locale and color theme and check permission denial in a browser with real permission UI. A fixture passing with a pre-granted test manifest cannot prove the real permission dialog works on every platform.

<a id="ch-16"></a>

## 16 · Two-person team and contribution evidence

**What can be established.** The two-member description and proposed 50:50 split were supplied for this guide. Git establishes a history of recorded changes. It cannot independently identify the person asking, measure effort, attribute pair programming or establish an equal split. The proposed ownership of **every** individual area below remains **unverified**. Labels “Member 1” and “Member 2” refer to the supplied proposal.

### Git evidence without personal identifiers

`git rev-list --count HEAD` returned 6. The union of local branches, remote-tracking branches and tags also contained 6 commits. `git rev-list --all --count` returned 38 when additional local references including agent and Codex namespaces were included. These extra references are not 32 additional reviewed team deliverables. Three distinct recorded author identity combinations appear in the inspected history. Aliases, automation, shared machines and merge identities are possible. Identity counts cannot establish team size. No identity has been mapped to either member.

| Commit | What the path history supports | What it cannot establish |
| --- | --- | --- |
| `c7aef88` | Initial server, demo, web and earlier extension material. `server/retry.ts` appears here. | Which team member designed the retry policy |
| `69cc66a` | Broad extension work including TS worker, task manager, shared logic, UI and tests, with server/web changes | A clean split between frontend and backend authorship |
| `5f75e1c` | Build or packaging paths including distribution files and a root change | Ownership of the source represented by generated code |
| `e49da33` | Merge with two parents | Individual implementation work based only on a merge record |
| `04d17c3` | Shared and background changes including task and seat-selection history | Sole authorship of the current algorithm |
| `aa5b02d` | Broad changes including `seat-map-vision.ts`, UI, worker, server entry, tests and distribution | Ownership of later uncommitted changes |

At inspection time `A/mcp.ts`, `A/planner.ts`, `E/ai/seat-grid.ts` and `test/best-seats-browser.test.mjs` were untracked. The inspected path logs had no commit for these paths even across all local refs. Several other important paths are modified relative to HEAD. A line attribution on the last commit would omit current work. A recorded author on a file is not proof of exclusive responsibility for the design.

### Verify the proposed split one responsibility at a time

| Proposed owner and responsibility | Repository evidence for the work | Evidence to supply before using “I” |
| --- | --- | --- |
| Member 1 · AI agent architecture | `A/session.ts`, `A/planner.ts`, `TM` | Which boundary did you design? Attach a design note, review or specific change. |
| Member 1 · Node and Express | `server/index.ts` and `A/session.ts` | Which handler did you write? Show the validation and an error case. |
| Member 1 · Gemini and OpenAI | `E/ai/api-client.ts`, `seat-map-vision.ts`, `A/planner.ts` | Which provider adapter did you implement or debug? Name a payload discrepancy you resolved. |
| Member 1 · MCP orchestration | `A/mcp.ts` and `test/agent-mcp.test.ts` | Identify a diff or pair-programming record and explain plan binding. |
| Member 1 · Decisions, retries and errors | `E/ai/model-request.ts`, `A/planner.ts`, older `server/ai.ts` and `retry.ts` | Which policy and version did you change? Give the actual failure and test. |
| Member 1 · Seat algorithm | `E/ai/seat-grid.ts`, `seat-map-vision.ts`, `E/shared/seat-selection.ts` | Separate pixel recognition, window scoring and browser integration. Which did you personally implement? |
| Member 1 · Socket.IO communication | `server/index.ts`, `web/main.jsx` | Which end of the relay and which message types did you own? |
| Member 1 · Backend and algorithm tests | `test/agent-mcp.test.ts`, `browser-follow.test.ts`, `extension-seat-map-vision.test.ts`, `best-seats-browser.test.mjs` | Name an assertion you wrote and the regression that motivated it. |
| Member 2 · React and TypeScript frontend | `E/ui/app.tsx`, `assistant.tsx`, `web/main.jsx` | Which screens, state hooks and accessibility changes were theirs? The dashboard entry itself is JSX. |
| Member 2 · MV3 architecture | `browser-extension/manifest.json` and both Vite configs | Which permissions, entry points or packaging decisions did they own? |
| Member 2 · Worker and content scripts | `E/background/service-worker.ts`, `E/content/content.ts` | Identify the messages and verification rules they implemented. |
| Member 2 · Persistent workflow | `E/shared/types.ts`, `TM`, `E/storage/storage.ts` | Which states, migration or recovery tests were theirs? |
| Member 2 · Chromium and Playwright | `A/browser.ts`, `A/session.ts` and browser tests | Distinguish writing browser automation from writing fixture harnesses. |
| Member 2 · DOM observation | `E/content/content.ts`, `canvas-observation.ts` | Name a site change and the observation they added. |
| Member 2 · Approval and resumption | `TaskView`, `approveTask`, `continueTask`, `recheckSeatClick` | Identify which UI and worker checks each teammate implemented. |
| Member 2 · Frontend and automation tests | `test/voice-browser.test.mjs`, `classroom-browser.test.mjs`, `booking-browser.test.mjs` | Which scenarios did they write, review or run? |
| Shared · Architecture, integration, E2E, debugging, security, docs, deployment | Cross-module interfaces, tests, README, build and load workflow | Record who led, paired, reviewed and demonstrated each item. Public deployment is unverified. |

**Fill this out for each real example.** “The user-visible problem was [problem]. I was responsible for [scope]. My teammate owned [scope]. We agreed on [interface]. I changed [function] in [file] and added [test]. The evidence is [artifact]. We observed [result]. The remaining limitation is [limit].”

**A safe answer until attribution is confirmed.** “We built this in a two-member team. I can walk through how the planner, MCP tools and seat-selection logic interact with the extension. For a specific contribution, the change I can substantiate is [insert an actual change], and we integrated it with [teammate's verified work].” Never present the bracketed text as a finished claim.

<a id="ch-17"></a>

## 17 · Résumé defense and corrected language

The three supplied bullets are reproduced below with light punctuation edits. Suggested wording is conditional on confirming your own role.

### Bullet 1 · Chrome extension and persistent workflow

> Built a Chrome extension in a two-member team where a Gemini/OpenAI agent automates multi-step movie-ticket booking, asking for user approval before acting and stopping before payment. A persistent 15-state workflow coordinates React interfaces, service workers, and content scripts for resumable automation.

| Claim | Verdict and defense |
| --- | --- |
| Built in a two-member team | Team size is user-supplied. Individual authorship and equal effort remain unverified. |
| Chrome extension, React, worker and content scripts | Supported by the manifest, UI entries and worker/content handlers. There is one declared background service worker in this package. |
| Gemini/OpenAI agent automates booking | Qualify the scope. Both providers can extract booking text. The TypeScript worker controls the workflow. Gemini alone handles the visual model path. Local parsing works without a key. |
| Asks for approval before acting | Approval gates opening and automating BookMyShow. Parsing, persistence and possible provider calls occur earlier. Screenshot sharing and automatic visual selection have additional rules. |
| Stops before payment | Implemented intention and tested controls. `PRICE_HANDOFF` and `PAYMENT_HANDOFF` differ. Do not claim a guarantee for every possible site redesign. |
| 15-state persistent workflow | Supported by counting the union and tracing the storage writes. It supports specific continuation and correction paths. Uninterrupted restart recovery and completed live purchases are unverified. |

**Suggested wording** — “Built a Manifest V3 Chrome extension in a two-person team to assist movie booking. Combined optional Gemini or OpenAI request extraction with a 15-state workflow in Chrome storage, user approval before site navigation and a manual checkout handoff.”

**Likely challenge.** “Did the model drive the browser?” Answer with the separation between structured extraction, Gemini visual evidence, deterministic action selection and content-side checks. Use one pending field or seat label as proof.

### Bullet 2 · Gemini, MCP, retries and automated tests

> Integrated Gemini and four Model Context Protocol (MCP) tools in a Node.js agent with jittered retries (up to six attempts) and validation of model decisions, backed by 190 passing automated tests.

| Claim | Verdict and defense |
| --- | --- |
| Node agent with Gemini | Supported. `A/planner.ts` calls Gemini for requests beyond the local parser. The managed agent does not use the extension's OpenAI settings. |
| Four MCP tools | Supported when qualified as browser tools. `browser_open`, `browser_search`, `browser_follow` and `browser_play` plus a separate `resolve_homepage` directory tool make five distinct names overall. |
| Jittered retries up to six | Misleading for the active agent. The older `server/ai.ts` and `server/retry.ts` implement this policy. Active planning imports the three-attempt deterministic backoff helper. |
| Validation of model decisions | Supported with scope. `parsePlan` validates type, site, query and requested action. MCP compares the parsed plan. The browser validates the actual result. Older `parseDecisionReply` is a different protocol. |
| 190 passing tests | The exact historical count is unverified. This review observed 192 passing Node test entries across 25 files, including parent and nested tests. The default script alone reported 128. The full set includes the extension, UI and server. |

**Suggested wording** — “Integrated optional Gemini planning with four in-process MCP browser tools and a homepage resolver. Validated requested actions and tool arguments and used bounded retries. Verified 192 passing Node test entries across 25 project test files in the reviewed working tree.”

Use the count only with the recorded scope and revision. For a résumé that must stay current across revisions, omit the number or state “covered by unit and simulated browser tests.” A claim of 190 at an earlier date would need the corresponding revision, commands and report.

### Bullet 3 · Adjacent seating

> Designed a seat selection algorithm using connected-component analysis, sliding windows, and weighted distance scoring to optimize adjacent seat allocation on simulated 450-seat maps.

| Claim | Verdict and defense |
| --- | --- |
| Designed personally | Unverified. The implementation is present. Use team language until attribution is established. |
| Connected components | Supported by the green mask and iterative eight-neighbor traversal in `readSeatBoxes`. It detects boxes. Their identities require separate evidence. |
| Sliding windows | Supported in `groupHints`, `chooseAdjacentSeats` and `findBestAdjacentSeatBlock`. The visual path checks geometry as well as numbers. |
| Weighted distance | Supported. Visual x and y weights are 1 and 0.18. DOM uses a row penalty of 1,000 plus numeric centering. These are different heuristics. |
| Optimize | Qualify as ranking feasible candidates. Global optimality, improvement percentage and live accuracy are unverified. |
| Simulated 450-seat maps | Supported by the 15 × 30 draw loop and several scenarios on that layout. The model response is mocked. No evidence of 450 individually recognized labels. |

**Suggested wording** — “Ranked adjacent seat groups using connected-component detection on canvas images, sliding windows and weighted distance. Tested the workflow on a simulated 450-position seat map, including delayed updates and a seat selling during selection.”

### Stack verification

Every technology named in the supplied stack has a concrete code or build reference. TypeScript appears in `server/` and `E/`. React renders the extension and dashboard. Node, Express and Socket.IO meet in `server/index.ts`. MV3 is declared in the manifest. Playwright launches in `A/session.ts`. Zod validates `planSchema`. The MCP SDK is imported in `A/mcp.ts`. Gemini and OpenAI are called by HTTPS from `E/ai/api-client.ts`. Vite builds the extension and serves the dashboard. Section 20 gives the dependency-level explanation. Presence in code does not prove personal integration work or availability of a live provider account.

<a id="ch-18"></a>

## 18 · Presenting the project aloud

These are practice scripts in team language. Speaking times are approximate. Replace any contribution statement with a verified example. Pause to show the named artifact during the long walkthrough.

### About 30 seconds

“TaskPilot is a Chrome extension that helps prepare movie bookings and perform browser tasks. A user can type or dictate a request. We extract the details, ask for anything missing and show a review before opening BookMyShow. A 15-state workflow tracks progress. The interesting part is verification. For example, if a seat click may already have worked, we check the page before taking another action. Checkout stays with the user.”

### About one minute

“TaskPilot helps a user turn an instruction into a sequence of browser actions they can review. Suppose someone asks for two Gold tickets tomorrow evening. The extension can parse the request locally or use Gemini or OpenAI to extract details. It asks about missing fields such as language and seat position. After approval, the service worker opens BookMyShow and a content script observes the actual page.

The worker checks the city, film, date, show and quantity. It can choose adjacent seats from buttons, or with consent it can use Gemini and local image analysis on a canvas. It checks what changed after a click and pauses when it cannot confirm the effect. Payment stays manual.

We also have an optional Node application that runs constrained public searches in a separate Playwright browser. That separation lets me explain exactly which browser session and permissions each feature uses.”

### About two minutes

“TaskPilot is a two-person browser automation project. We wanted to help with tasks where one instruction expands into many smaller choices. Movie booking is a good example because a wrong date or seat matters, and pages can change between reading them and clicking.

The main product is a Manifest V3 extension. React provides the popup, side panel and settings. The worker owns the booking workflow, and the content script observes and interacts with the page. We store a 15-state task in Chrome local storage, so closing the popup does not erase the request.

If a provider is configured, Gemini or OpenAI can extract structured fields. Local code validates the response and checks explicit preferences. If a required value is missing, the panel asks. The user approves the summary before the extension opens the booking site.

For a seat map with clickable controls, we group by row and test consecutive windows. A canvas is harder because one HTML element can contain hundreds of seats. With consent, we combine Gemini's reading of the labels with locally measured seat outlines. We rank candidate groups, recheck the current map and verify each action. If confirmation is uncertain, we preserve the pending seat and inspect again. We hand control back for checkout.

A separate Node agent supports public browsing. It uses local patterns or Gemini to produce a constrained plan, calls one of four MCP browser tools and verifies the result using Playwright. The same project also has direct in-window commands for tasks like Classroom lookup.

We verified the logic with automated tests including synthetic browser pages and a 450-position map. Those tests establish behavior on the fixtures. A real booking site can change, so I would prioritize recovery after worker interruption and more varied page fixtures.”

### About five minutes · technical walkthrough

**0:00–0:45 · Show the system diagram.** “Start with a user who wants two seats together for a particular film. The user cares about the exact film, date, language and location. We built TaskPilot to collect those constraints and perform limited steps that can be checked. The main application is a Chrome extension. There is also a local React dashboard, an Express and Socket.IO server and a separate Playwright browser for public searches. I separate these paths because each one has different access to the user's browser.”

**0:45–1:30 · Show the review screen.** “The user types or dictates an instruction. Speech fills an editor and the user submits it. The popup and side panel share React code. A runtime message reaches the extension service worker, which checks the sender and the message shape. The worker creates a task ID, records the request and begins parsing. Gemini or OpenAI can help extract fields. Known expressions can also be parsed locally. We distinguish screening format, price tier and physical seat position. If the request gives two Gold tickets in Telugu 2D but says nothing about position, the next prompt asks where the user wants to sit.”

**1:30–2:15 · Draw the state transitions.** “The worker saves one of fifteen booking statuses, together with the request, progress and pending action information. Once the critical fields are known, it waits for approval. Approval opens a new BookMyShow tab. A content script in that tab reads the visible page and returns bounded data about controls and page state. The worker checks the tab before and after inspection. It verifies the city and exact title and checks the requested version and date. When show candidates stabilize, it chooses the earliest compatible time or pauses if multiple venues are tied.”

**2:15–3:10 · Draw a row with a gap.** “Suppose the remaining seat numbers are four, five, seven and eight. For two tickets the middle window fails because five and seven are separated. The button path groups by row, checks selected seats and ranks the valid blocks. For a canvas, the browser has a drawing surface instead of separate accessible buttons. With task-specific consent, the application captures the visible map, measures green connected components and asks Gemini for structured label and category evidence. It validates row and number consistency and compares positions with local boxes. A candidate must satisfy adjacency, category, confidence and any explicit seating preference.”

**3:10–3:55 · Show the late-confirmation example.** “The proposed click is tied to an observation and image fingerprint. Just before the gesture, the workflow rechecks the booking and map. It records the pending label first. This matters because a single gesture can select an entire group after a delay. Clicking again could undo a correct selection. The recovery path reads stable images and compares the selected boxes with the plan. In one fixture, a single gesture for H15 eventually confirms H15 and H16. We then stop at review. The program does not purchase tickets.”

**3:55–4:35 · Switch to the server path.** “For a public request like searching MDN and opening the closest result, the dashboard can start a managed session. Node tries a local plan before Gemini. A schema restricts the sites and actions, and the original text must support the selection. A local MCP client discovers the tool and calls it over an in-memory connection. The handler compares the supplied plan with the authorized one. Playwright checks the field, results, destination and heading. The server reports progress, and it closes the managed browser on stop or disconnect.”

**4:35–5:00 · Close with evidence.** “The reviewed project produced 192 passing Node test entries across four groups, including browser fixtures. The dense map has fifteen rows of thirty positions with mocked model responses. Live availability and reliability are separate questions. My next engineering priority would be stronger interruption recovery and tests for competing state writes. I would measure incorrect actions as well as successful completions.”

**If the demo fails.** Show the synthetic fixture, the relevant guard and the expected status. Say what the program could not confirm. Avoid claiming that an unobserved action completed.

### Demonstration plan for a technical interviewer

| Time | Show | Explain |
| --- | --- | --- |
| Before the meeting | A matching unpacked build and a local synthetic fixture | Confirm the version. Keep account data, diagnostic output and credential fields off screen. |
| First interaction | Submit an incomplete booking with no provider key configured | Identify the pending field. Explain why the tab is still closed. |
| First decision | Supply a valid seat position and display the approval summary | Point out the separate fields for tier, screening format and physical seat position. |
| If asked for implementation | Open `TM:startTask` and the 15-value `TaskStatus` definition | Trace the exact transition that led to the prompt and the record that survives popup closure. |
| If asked about algorithms | Show the two draw loops and late-selection assertions in `test/best-seats-browser.test.mjs` | Derive 450. Distinguish local connected components, model labels and the final gesture count. |
| If asked about the backend | Show `planRequest`, `runBrowserTool` and the argument comparison | Explain why this command can run locally, which tools exist and where the current retries come from. |

**Personal contribution rehearsal.** Choose one backend or algorithm change you can verify and one interface you coordinated with your teammate. For each, prepare the original failing input, the expected result, your exact change, a test that would fail without it and how the other module used the result. If you lack evidence of authorship, explain the mechanism as a team outcome. A file tour alone cannot establish who wrote it.

<a id="ch-19"></a>

## 19 · Repository and test atlas

### How to navigate this codebase

Start from an executable entry and follow imports. Code existing in a folder establishes that the code exists. A reachable call from a running entry point is stronger evidence for a feature. Here the file tables identify key symbols with their first declaration lines. The final column lists selected source dependencies, including type imports. A dash means no selected import is needed to explain that row.

| Root path | Role and relationship |
| --- | --- |
| `package.json` · `package-lock.json` | ESM mode, Node engine, scripts and direct ranges vs resolved dependency graph. The current lock has 285 package entries excluding the project root. |
| `tsconfig.json` | ES2022, NodeNext server and non-extension TypeScript tests, strict off, no emit. Some imported shared files can enter the program transitively. |
| `tsconfig.extension.json` | ES2022, ESNext with bundler resolution, React JSX, DOM and Chrome types, strict on, no emit. Includes extension TypeScript and extension-prefixed TS tests. Web JSX and MJS files are not comprehensively checked by these configs. |
| `vite.extension.config.js` | Multi-entry Vite build for three HTML pages, module worker and dashboard bridge. Relative base, named entries, hashed assets, manifest copy and first-pass output clearing. |
| `vite.extension.content.config.js` | Second pass keeps prior output, inlines dynamic imports and emits a classic immediately invoked function expression. `new Script` from Node VM checks syntax as a classic script. It does not execute or prove browser behavior. |
| `dist/` and `dist/assets/` | Generated manifest, popup, options, side panel, worker, content script, Classroom bridge and hashed JS/CSS chunks. Regenerate from sources. A changed hash can be ordinary build output. |
| `README.md` · `BASELINE.md` | Setup and behavior notes, older prototype claims and a resolved city-route regression. Confirm the current path in code. |
| `docs/BROWSER_AGENT.md` · `docs/TaskPilot-Guide.html` · `docs/TaskPilot-Guide.pdf` | Browser-agent usage and an older 14-page engineering guide. The earlier design and current implementation diverge on MCP. |
| `start.bat` · `.env.example` · `.gitignore` | Windows startup, configuration name template and local exclusions. See 15 for active readers. |
| `node_modules/` · `data/` · `.env` · `debug.log` · `.git/` | Installed third-party output, private local data, private configuration, diagnostics and version-control metadata. A profile directory can be created by older code. No private records are needed to defend architecture. |

### Build and runtime file map

### `browser-extension/`

| File | Job and key declarations | Selected imports |
| --- | --- | --- |
| `manifest.json` | Package declarations, hosts, messaging and script registrations.  | — |
| `popup.html` | Compact surface shell that loads the shared React entry.  | — |
| `sidepanel.html` | Persistent side-panel shell using the same entry.  | — |
| `options.html` | Settings shell selected by pathname.  | — |
| `content.js` | Older observation/action connector with different messages. `observe:42`, `act:91` | — |
| `service-worker.js` | Earlier dashboard tab bridge. Vite uses the TypeScript entry instead. `replyFromTab:13` | — |
| `popup.js` | Older tab scanner and local-dashboard link launcher. `observeTab:14` | — |
| `popup.css` | Styles for the older popup.  | — |

### `browser-extension/src/ui/`

| File | Job and key declarations | Selected imports |
| --- | --- | --- |
| `app.tsx` | Mount, subscribe, handle commands, review task and configure providers. `AppErrorBoundary:13`, `useExtensionState:45`, `useCommand:73`, `TaskView:143`, `TaskApp:360`, `SettingsApp:525` | booking-preferences, seat-position, react, react-dom/client |
| `assistant.tsx` | Window, active host, mode, status and panel commands. `Assistant:10` | react, classroom, launch, open-command |
| `voice-input.tsx` | Field session, caret, cancellation and partial transcript UI. `VoiceInput:29` | react, voice-recognition, voice-text, voice-input.css |
| `voice-recognition.ts` | Browser recognizer wrapper, deadlines and locale fallback. `VoicePhase:22`, `englishDictation:25` | — |
| `voice-text.ts` | Field-specific normalization and insertion. `spokenText:32`, `insertSpeech:63` | booking-preferences, types |
| `style.css` | Shared extension layout, task controls, seat preview and accessibility states.  | — |
| `voice-input.css` | Dictation controls and status styling.  | — |

### `browser-extension/src/background/`

| File | Job and key declarations | Selected imports |
| --- | --- | --- |
| `service-worker.ts` | Message dispatch, direct commands, tab events and storage access. `dispatch:25` | api-client, classroom, browser-command, launch |
| `task-adapters.ts` | Resolve one available implementation by adapter ID. `TaskAdapter:16`, `getTaskAdapter:46`, `getCurrentTaskAdapter:52` | agent-contracts, types, storage, task-manager |
| `task-manager.ts` | Own requirements, state, navigation, seat effects and recovery. `startTask:159`, `answerRequirement:244`, `approveTask:337`, `advanceTask:993`, `continueTask:1701`, `cancelTask:1746` | api-client, model-request, booking-instruction, seat-map-vision |
| `browser-manager.ts` | Control tab focus, inspect, capture and send typed browser actions. `openBookingTab:34`, `inspectBookingTab:59`, `inspectActiveTab:91`, `captureBookingScreenshot:117`, `performBookingAction:164` | types, agent-contracts, content-script-bridge, seat-map-capture |
| `content-script-bridge.ts` | Send to the tab and reinject on a missing receiver. `isApprovedBookMyShowUrl:31`, `sendContentScriptMessage:46` | types, page-url |
| `message-security.ts` | Authenticate expected internal page URL or permitted external origin. `isTrustedExtensionPage:11`, `isTrustedWebAppSender:24` | — |
| `page-observation.ts` | Generic screenshot support with consent and observed tab checks. `hasScreenshotConsentFor:31`, `captureBrowserPageScreenshot:39` | agent-contracts, page-url |
| `seat-map-capture.ts` | Inspect PNG dimensions, capture and revalidate identity and geometry. `pngDimensions:21`, `captureSeatMapScreenshot:41` | content-script-bridge, agent-contracts, bookmyshow-route, seat-map-geometry |
| `seat-map-input.ts` | Dispatch and check the seat-pointer message envelope. `dispatchBookMyShowSeatClick:4` | agent-contracts, browser-manager |
| `seat-setup-transition.ts` | Guard setup and inspect after one continue click. `hasSeatButtons:24`, `isSeatMapReadyAfterSetup:31`, `clickSeatSetupContinueOnce:44` | types, seat-selection, bookmyshow-route |
| `browser-command.ts` | Run or stop a per-window command and publish session progress. `runBrowserCommand:15`, `stopBrowserCommand:9` | browser-command, live-panel, youtube, launch |
| `classroom.ts` | Identify account home, inspect course links, choose and verify. `inspectCourses:15`, `openCourse:104`, `navigateCourse:131` | — |
| `youtube.ts` | Read result links and check individual playback. `readVideos:5`, `inspectPlayer:23`, `runYouTube:41` | youtube |

### `browser-extension/src/content/`

| File | Job and key declarations | Selected imports |
| --- | --- | --- |
| `content.ts` | Page-oriented observation, DOM control discovery, action checks and message entry. `cityPicker:67`, `movieElements:127`, `observe:321`, `observeGenericPage:457`, `performAction:546`, `performSeatPointerAction:624` | types, agent-contracts, seat-selection, seat-map-geometry |
| `canvas-observation.ts` | Compose visible seat layers and report canvas geometry. `visibleSeatMapImage:10`, `observeCanvasGeometry:55` | types |
| `canvas-pointer.ts` | One pointer and compatible mouse event sequence. `dispatchCanvasPointerClick:1` | — |
| `classroom-bridge.ts` | Expose extension ID and version on the local dashboard only.  | — |
| `snapshot-dump.ts` | Prepare a sanitized page observation and cloned region for diagnostics. `redactFixtureText:8`, `sanitizeSnapshotForDump:26`, `captureSanitizedDom:42` | types |

### `browser-extension/src/ai/`

| File | Job and key declarations | Selected imports |
| --- | --- | --- |
| `api-client.ts` | Construct provider requests, decode booking fields and test connectivity. `testProviderConnection:83`, `systemInstruction:108`, `normalizeGeminiResponse:120`, `parseBookingInstruction:156` | bookmyshow-route, schemas, redaction, types |
| `model-request.ts` | Retry selected network failures, combine cancellation and deadline signals. `ModelUnavailable:2`, `retryDelay:11`, `requestModelJson:33` | — |
| `seat-grid.ts` | Detect local boxes and generate geometric hints for the model. `readSeatBoxes:11`, `matchingBox:64`, `groupHints:72` | — |
| `seat-map-vision.ts` | Prepare the composite crop, validate visual evidence and rank groups. `planSeatMapImageCrop:153`, `validateSeatMapVisionResult:321`, `analyzeSeatMapWithGemini:422`, `chooseAdjacentSeats:578` | zod, model-request, types, seat-map-capture |

### `browser-extension/src/shared/`

| File | Job and key declarations | Selected imports |
| --- | --- | --- |
| `agent-contracts.ts` | Shared task, action, observation, proposal and runtime contracts. `AgentTaskCoreSchema:40`, `SeatMapProposal:148`, `BrowserObservationSchema:251`, `BrowserActionSchema:267`, `AgentDecisionSchema:299` | zod |
| `types.ts` | Booking domain model, task flags, settings projections and aliases. `BookingRequest:21`, `TaskStatus:52`, `PriceBreakdown:80`, `TaskState:89`, `ExtensionSettings:130` | agent-contracts |
| `defaults.ts` | Provider defaults, time ranges and storage keys. `DEFAULT_MODELS:3`, `DEFAULT_SETTINGS:27` | types |
| `schemas.ts` | Runtime booking and configuration validation. `BookingRequestSchema:8`, `BookingDefaultsSchema:25` | zod |
| `messages.ts` | Strict input variants and typed responses for two trust levels. `parseExtensionMessage:61`, `parseExternalExtensionMessage:66`, `ExtensionResponse:76` | zod, types, agent-contracts |
| `redaction.ts` | Mask supported provider-key patterns in selected text. `redactApiKeyFragments:3` | — |
| `booking-instruction.ts` | Local label and phrase extraction, with optional model hints. `movieName:18`, `prepareBookingRequest:42` | booking-preferences, bookmyshow-route, cities, movie-matching |
| `booking-preferences.ts` | Time, format, ticket and price-tier disambiguation. `parseShowtimePreference:25`, `statedSeatCategory:77`, `explicitTicketCount:89`, `normalizeExplicitPreferences:104` | types, seat-position, 2D |
| `bookmyshow-route.ts` | Calendar and route validation, seat and food path recognition. `localDate:1`, `calendarDate:16`, `bookMyShowRouteDate:33` | — |
| `cities.ts` | Canonical keys, destination detection and verification fallback. `bookMyShowCityKey:11`, `requestedCity:16`, `bookMyShowCityMatches:51` | — |
| `movie-matching.ts` | Explicit title correction and exact event matching. `bookingMovieTitle:10`, `movieRoute:15`, `sameMovie:34`, `findExactMovieLinks:38` | types, cities |
| `showtime-selection.ts` | Listing signature, venue and time evidence, show choice. `listingState:5`, `matchesRequestedVenue:19`, `matchingSeatHeader:68`, `confirmedBookingShow:90`, `findShowtimeOptions:117` | types, movie-matching, bookmyshow-route |
| `seat-position.ts` | Parse position language and apply it to a ranked list. `parseSeatPosition:4`, `explicitSeatPosition:27`, `preferredBlock:39` | — |
| `seat-selection.ts` | Tier and quantity inference, popup diagnostics and button-based groups. `getSeatCategoryAvailability:115`, `seatCategoryPrice:131`, `selectedSeatCount:349`, `findBestAdjacentSeatBlock:380` | types, seat-position |
| `seat-map-geometry.ts` | Image identity and coordinate transforms. `screenshotFingerprint:22`, `canvasGeometryFingerprint:31`, `screenshotPointToViewport:51` | agent-contracts |
| `page-url.ts` | Limit observation to appropriate URLs and remove link query/fragment. `isSafeWebPageUrl:1`, `safeObservationHref:11` | — |
| `live-panel.ts` | Open the panel and store its desired view per window. `opensBookingPanel:1`, `panelRequestKey:5`, `openLivePanel:7` | — |
| `browser-command.ts` | Common tab commands and status record. `tabCommand:19`, `browserStatusKey:38`, `BrowserStatus:39` | youtube |
| `youtube.ts` | Parse explicit and contextual requests and rank eligible video titles. `parseYouTube:17`, `selectVideo:55` | — |

### `browser-extension/src/storage/`

| File | Job and key declarations | Selected imports |
| --- | --- | --- |
| `storage.ts` | Migrate and project settings, normalize and sanitize the task. `normalizeStoredSettings:15`, `publicSettings:69`, `readTask:82`, `normalizeStoredTask:101`, `writeTask:122` | defaults, agent-contracts, redaction, schemas |

### `web/`

| File | Job and key declarations | Selected imports |
| --- | --- | --- |
| `index.html` | HTML root and module reference for the local page.  | — |
| `main.jsx` | React dashboard, booking relay, launch paths and managed activity. `App:20`, `BrowserAgent:319` | react, react-dom/client, socket.io-client, style.css |
| `open-command.ts` | Validate addresses and classify open requests. `publicAddress:3`, `openCommand:14` | launch |
| `launch.ts` | Launch directory, literal domains, course and app detection. `launchTarget:26`, `mentionsApp:39`, `isCourseName:44`, `requestedCourse:49` | — |
| `style.css` | Dashboard field, status, progress and layout styles.  | — |

### `server/agent/`

| File | Job and key declarations | Selected imports |
| --- | --- | --- |
| `session.ts` | Per-socket ownership, deadlines, browser lifecycle and Windows events. `attachAgent:9` | playwright, socket.io, browser, planner |
| `planner.ts` | Fixed sites, strict union, local planner and optional Gemini planning. `planSchema:11`, `parsePlan:24`, `explicitPlan:53`, `planRequest:68` | zod, model-request |
| `mcp.ts` | In-process invocation and tool registrations for two capabilities. `invoke:17`, `resolveLaunch:38`, `runBrowserTool:51` | @modelcontextprotocol/sdk, zod, launch, planner |
| `browser.ts` | Navigation, input guards, search evidence, rechecks and follow path. `permitted:7`, `observe:13`, `openResult:22`, `browse:43` | playwright, safety, planner, results |
| `results.ts` | Read, normalize, restrict, deduplicate and score results. `contentUrl:8`, `readResults:21`, `chooseResult:50` | playwright, safety, planner |
| `playback.ts` | Verify expected video and advancing playback outside ads. `verifyPlayback:4` | playwright, results |
| `windows.ts` | Validate app names and handle lookup and confirmation. `installedName:40`, `windowsApp:45` | node:child_process, node:util, node:path, zod |

### `server/`

| File | Job and key declarations | Selected imports |
| --- | --- | --- |
| `index.ts` | Live Express/Socket.IO startup, binding, relay and agent attachment. `isCommand:32`, `isExtensionResponse:54` | express, session, node:http, socket.io |
| `safety.ts` | Shared restriction, route, payment, sensitive-text and redaction helpers. Used in part by the live agent. `isAccessBlocked:6`, `isPaymentUrl:7`, `isAllowedUrl:8`, `redact:14` | — |
| `action-policy.ts` | Legacy policy against a prior observation and allowed host set. `validateBrowserAction:12` | safety |
| `ai.ts` | Legacy Gemini action/show decisions and reply decoder. `extractJsonObject:80`, `parseDecisionReply:101`, `decide:112` | zod, retry |
| `browser.ts` | Legacy persistent context, optional external bridge and tab manager. `Handoff:5`, `BrowserTabManager:35`, `setExternalBridge:89`, `observe:125`, `act:173` | playwright, safety, action-policy |
| `booking-defaults.ts` | Legacy preferences and ranking weights. `BookingDefaultsSchema:8`, `bookingDefaults:55` | zod |
| `decision-engine.ts` | Legacy eligibility, alternative approval, weighted show ranking and ties. `timeScore:49`, `locationScore:60`, `selectShow:78` | booking-defaults, task-context |
| `retry.ts` | Older six-attempt policy with capped jitter. `isRetryableGeminiStatus:3`, `retryDelayMs:10`, `retryAfterMs:16` | — |
| `task-context.ts` | Legacy requirements, defaults, migration, questions and metrics fields. `extractRequirements:102`, `createTaskContext:180`, `classifyRequirements:274`, `applyRequirementAnswer:329` | booking-defaults |

### `demo/`

| File | Job and key declarations | Selected imports |
| --- | --- | --- |
| `index.html` | Static demo show buttons, three Gold seats and a calculated ₹320 per selected seat. No real purchase. `draw:10` | — |

### Legacy code worth understanding

`server/ai.ts` uses an older decision vocabulary of ACTION, SHOWS, ASK_USER, HANDOFF and STOP. Its reply parser scans balanced braces with string and escape handling before validating JSON. `server/task-context.ts` models original instruction, completed steps, asked fields, decisions and metrics. Its classification treats movie, city, date, ticket count and a requested missing budget differently from optional time and seating defaults. `server/decision-engine.ts` rejects invalid, unavailable and over-budget candidates, can rank using weights for time 0.35, location 0.30, price 0.25 and availability 0.10, and uses a tie threshold of 0.04. Those numbers are unrelated to the active visual distance weights.

`BrowserTabManager<T>` keeps a booking page, active page and set of temporary pages. It validates membership and closure before switching and can return focus or close temporary tabs. `server/browser.ts` can launch a persistent browser profile or use an older external bridge. `server/action-policy.ts` checks actions against the last observation and host list. These files are useful design and unit-test examples. The active `server/index.ts` imports `attachAgent` and does not instantiate this older booking engine. The older plain-JavaScript extension files are likewise distinct from the active Vite inputs.

### `test/` by behavior

Each row names a file under `test/`. A fixture is a controlled input or simulated page. A mock replaces an external dependency. An assertion is an executable statement of the expected outcome.

| File | What to inspect or explain |
| --- | --- |
| `safety.test.ts` | Payment, secret, host and access controls, legacy parsing, ranking, retry and tab behavior. |
| `extension-manifest.test.ts` | Source manifest and output references, built panel assets and classic content script. |
| `extension-messaging.test.ts` | Sender checks, command separation, consent normalization, link and message handling. |
| `extension-ai.test.ts` | Retry vs cancellation, cooldowns, provider data and local request recovery. |
| `extension-settings.test.ts` | Legacy key migration, provider separation, public projection and redaction. |
| `extension-voice.test.ts` | YouTube interpretation, matching and field-specific speech formatting. |
| `extension-cities.test.ts` | Destination changes, aliases and verified-city fallback regression. |
| `extension-movie-matching.test.ts` | Whole titles, dictation corrections, duplicate events and route matching. |
| `extension-booking-preferences.test.ts` | Exact positions, formats, counts, explicit time and tier distinctions. |
| `extension-booking-selection.test.ts` | Venue, dated header, count popup, selected controls, availability and adjacent groups. |
| `extension-bookmyshow-route.test.ts` | Timezone dates, valid calendar days, seat-layout and food routes. |
| `extension-seat-map-geometry.test.ts` | Independent x/y scale, clipping, bounds and fingerprint comparisons. |
| `extension-seat-map-vision.test.ts` | Consent, mock provider output, crop planning, validation, confidence and group preferences. |
| `extension-canvas-pointer.test.ts` | Event order and guarded single pointer sequence. |
| `extension-snapshot-dump.test.ts` | General observations, screenshot consent and fixture sanitization including browser cases. |
| `agent-mcp.test.ts` | Directory resolution, rejected requests, authorized tool invocation and cancellation. |
| `browser-agent.test.ts` | Local plans, rejected requests, fixture searches, changed inputs, forms and navigation. |
| `browser-follow.test.ts` | Explicit follow/play, eligible URLs, title scoring and changing result pages. |
| `open-command.test.ts` | Course instructions, public paths and application-name classification. |
| `booking-browser.test.mjs` | Stale parse cancellation, outage fallback, position, city changes, budget and DOM-seat workflow. |
| `best-seats-browser.test.mjs` | Nine simulated dense-map cases including mismatches, group updates and no repeated late gesture. |
| `seat-popup-browser.test.mjs` | Five resume scenarios including consent, legacy price tier and quantity slider. |
| `browser-panel.test.mjs` | Popup and dashboard use the current window with simulated video results and playback. |
| `voice-browser.test.mjs` | Synthetic recognition, cancellation, permission handling, dashboard and video command. |
| `classroom-browser.test.mjs` | Simulated home, account paths, accessible titles, extension fallback and ambiguous chooser. |

<a id="ch-20"></a>

## 20 · Technology and dependency handbook

### Languages, runtimes, APIs and formats

| Technology | From fundamentals to TaskPilot | Alternative and trade-off |
| --- | --- | --- |
| JavaScript and ECMAScript modules | JS runs callbacks and functions in browsers and Node. `import` and `export` connect files under `"type":"module"`. Async functions return promises. | CommonJS uses a different loading convention. A consistent ESM graph suits Vite and Node, but import resolution differs by build target. |
| TypeScript | Adds compile-time types, interfaces, unions and generics. `tsc --noEmit` checks code. Vite and tsx transform syntax for execution. | Plain JS avoids type tooling but catches fewer incompatible messages before testing. |
| JSX and TSX | Markup-like expressions compile to React element creation. `web/main.jsx` and `E/ui/app.tsx` illustrate both. | Direct DOM creation is used for the Classroom chooser. It suits small isolated injected functions. |
| HTML and CSS | HTML describes page structure and forms. CSS handles layout, responsive widths, colors and focus. CSS selectors also identify controls. | Component libraries can standardize controls but increase dependency and styling constraints. |
| JSON and JSON Schema | JSON carries model and tool data. Provider schemas describe expected output structure. Zod independently checks decoded objects. | Free-form text is easy to read but harder to validate. A binary format would require more boundary code here. |
| Markdown, Mermaid and PDF | The repository uses Markdown for instructions. This guide expresses architecture and sequences as Mermaid text and supplies a printable companion. | A drawing editor offers layout control, with less convenient text-based version history. These are documentation formats. |
| Windows batch and PowerShell | Batch starts the dev workflow. The fixed embedded PowerShell script queries Windows Start entries and calls Shell.Application after confirmation. | OS-native integration is practical on Windows. Cross-platform launching would require separate implementations. |
| DOM and accessibility APIs | Query selectors, roles, visible labels, ARIA relationships and rectangles turn a live document into evidence. | Stable application IDs or an official API would reduce heuristic reads. The target markup is outside project control. |
| Canvas 2D and typed arrays | Draw and decode images, inspect RGBA bytes with a compact mask, dispatch pointer and mouse events. | DOM controls are easier to address when present. A general image model alone would lose the local geometry check. |
| Web Crypto and encoding | `crypto.randomUUID` identifies tasks and requests. `crypto.subtle.digest` hashes image bytes. `atob`, `btoa`, `TextEncoder`, Blob and object URLs handle binary data. | A simple checksum is cheaper but weaker for equality checks. Hashes are not encryption. |
| Fetch, HTTP and HTTPS | Fetch sends requests and returns promises for responses. Status codes and `Retry-After` inform retry policy. HTTPS protects data in transit. | A provider SDK can abstract envelopes but would add a client dependency and its own retry behavior. |
| URL, regex and internationalization | `URL` parses origins and routes. Regular expressions match dates and commands. Unicode normalization reduces text variation. `Intl` handles local days. | A parser library could handle more language forms but needs clear conflict and time policies. |
| Chrome extension APIs | Runtime messaging, tabs, windows, side panel, storage, permissions, scripting and tab capture connect isolated parts. | A website alone cannot generally inspect an unrelated signed-in tab. The browser extension requires installation and permissions. |
| SpeechRecognition and MediaDevices | Browser speech events produce drafts. `getUserMedia` checks microphone access and tracks are stopped. | Local transcription could improve offline control at substantial model size and runtime cost. |
| Node built-ins | `node:http` wraps Express. `node:child_process` and `node:util` launch a fixed Windows program asynchronously. `node:path`, `node:url`, `node:fs` and `node:vm` support builds. `node:test` and `node:assert/strict` run tests. | External libraries could add test assertions or server abstractions. The built-ins reduce separate packages for these operations. |
| Git, npm and lockfile | Git records snapshots and history. npm resolves ranges and runs scripts. `package-lock.json` records a resolved graph. | Other package managers have distinct lockfiles. Committed history still excludes unsaved or untracked work. |

### Every direct package

The version in this table is the root resolution in `package-lock.json`. Newer releases may exist. A caret in `package.json` expresses a compatible range. For example, `playwright` is declared as `^1.49.1` but resolved here to 1.65.2.

| Runtime dependency | Mechanism and use | Comparable alternative and cost |
| --- | --- | --- |
| `@modelcontextprotocol/sdk` 1.32.2 | `A/mcp.ts` uses v1 Client, McpServer and paired in-memory transports to register, discover and invoke tools. | Direct calls are simpler. The SDK adds explicit schemas, discovery and protocol overhead. |
| `express` 4.22.3 | Static middleware on an HTTP server in `server/index.ts`. | Node HTTP alone is smaller but needs custom file serving and routing. |
| `playwright` 1.65.2 | Drives isolated Chromium pages and persistent test contexts. Locators, route fulfillment and browser events enable deterministic browser tests. | Puppeteer also drives Chromium. Selenium offers another driver model. Changing requires rewriting the fixture and automation APIs. |
| `react` 18.3.1 | Components, hooks, state and effects in extension and web views. | Vue or native DOM management could accomplish similar UI work. Existing components and hooks would need porting. |
| `react-dom` 18.3.1 | Binds React output to an HTML root through `createRoot`. | Direct DOM updates avoid the renderer but move reconciliation into application code. |
| `socket.io` 4.8.4 | Server-side connection events, named messages, replies and cleanup. | Raw WebSocket requires more application-level protocol decisions. |
| `socket.io-client` 4.8.4 | Browser connection, events, timeout acknowledgments and lifecycle in `web/main.jsx`. | Fetch and polling are simple for individual queries but need extra handling for streamed progress. |
| `zod` 3.25.76 | Runtime validators with `parse`, `safeParse`, strict objects and discriminated unions. Types can be inferred from schemas. | JSON Schema with Ajv could increase interchangeability but needs equivalent type mapping and custom business checks. |

| Development dependency | Mechanism and use | Alternative and limitation |
| --- | --- | --- |
| `@types/chrome` 0.3.10 | Compiler declarations for Chrome extension APIs in the extension tsconfig. | Handwritten types can drift from browser behavior. Declarations cannot grant permission. |
| `@types/react` 19.3.3 | JSX, component, hook and event typings. | Aligning the type major with React 18 could reduce version mismatch risk. A passing compile does not prove all typed APIs exist at runtime. |
| `@types/react-dom` 19.3.0 | DOM renderer declarations for React. | Same major-version caveat. It does not install a newer renderer. |
| `concurrently` 9.2.5 | Runs web and server dev commands together. | Two terminals offer separate logs with more manual coordination. |
| `tsx` 4.23.15 | Executes TypeScript entry points and tests without a separate emitted JS tree. | Precompilation adds a build step. Execution without type checking is why `typecheck` is separate. |
| `typescript` 5.9.3 | Provides the compiler and static analysis for two configurations. | Runtime schemas remain necessary for untrusted data. JS with JSDoc is a lighter migration option. |
| `vite` 6.4.6 | Serves the dashboard and bundles extension HTML, module entries and classic content script. Uses transformation and Rollup build tooling. | A custom Rollup or webpack pipeline could do this with more explicit configuration. Vite still needs two output configurations here. |

### Indirect dependency inventory

A **transitive dependency** is installed because another package depends on it. The lockfile also describes nested versions and alternative operating-system binaries. The index below groups remaining names by technical role. It records availability in the graph, without claiming application-level use of every API. The trade-off for a whole group belongs to the parent library that selects it. In a checkout, `npm explain package-name` traces the chain for an installed package. Use the lockfile for other platform variants.

| Lockfile names or package family | What the group supplies and why it appears |
| --- | --- |
| `@types/*` | Editor and compiler declarations for Chrome, CORS, ESTree, HAR, Node, React, React DOM and WebSockets. These describe API shapes without runtime enforcement. |
| `@esbuild/*` | Native esbuild binaries selected by operating system and CPU. They accelerate transformation but add platform-specific packages. |
| `@rollup/*` | Native Rollup variants for different platforms. Platform-specific resolution is the trade-off for native tooling. |
| `@hono/node-server`, `hono`, `express-rate-limit`, `jose`, `pkce-challenge`, `eventsource`, `eventsource-parser` | HTTP server adapters, rate limiting, token/authorization utilities and server-sent event parsing available through dependency chains. Their presence does not enable authentication or rate limiting in TaskPilot. |
| `ajv`, `ajv-formats`, `json-schema-traverse`, `json-schema-typed`, `zod-to-json-schema`, `fast-uri`, `fast-deep-equal`, `require-from-string` | Schema compilation, formats, traversal, schema conversion, URI support, equality and dynamic module loading helpers. They support data tooling at the cost of additional library code. |
| `@socket.io/component-emitter`, `engine.io`, `engine.io-client`, `engine.io-parser`, `socket.io-adapter`, `socket.io-parser`, `ws`, `xmlhttprequest-ssl` | Event emitter, transport negotiation, framing, socket routing, WebSocket and HTTP request support. A raw WebSocket design would need its own event protocol. |
| `accepts`, `negotiator`, `content-type`, `media-typer`, `mime`, `mime-db`, `mime-types`, `type-is`, `content-disposition`, `vary` | Match content types, parse HTTP metadata and manage representation headers. A minimal server could implement a smaller subset with less compatibility. |
| `body-parser`, `raw-body`, `bytes`, `iconv-lite`, `qs`, `cookie`, `cookie-signature`, `cors` | Parse requests, body sizes, character encodings, query strings, cookies and cross-origin headers. Only mounted middleware actually processes a request. |
| `express`, `router`, `path-to-regexp`, `methods`, `parseurl`, `encodeurl`, `forwarded`, `proxy-addr`, `ip-address`, `ipaddr.js` | Dispatch HTTP routes and handle URL, method, forwarded address and IP details. Indirect Express versions can coexist with the direct version. |
| `serve-static`, `send`, `range-parser`, `etag`, `fresh`, `statuses`, `http-errors`, `finalhandler`, `escape-html`, `on-finished`, `destroy`, `unpipe`, `ee-first` | Serve files, check caching and ranges, represent errors and manage stream completion. Static hosting could delegate these jobs to another server. |
| `playwright-core` | Browser automation engine used by the Playwright facade. Lower-level calls would expose more browser setup details. |
| `scheduler`, `js-tokens`, `loose-envify`, `object-assign`, `csstype` | React scheduling, tokenization, environment substitution, property copying and CSS typing. These support rendering and builds without being application-level state management. |
| `esbuild`, `rollup`, `postcss`, `source-map-js`, `nanoid`, `fdir`, `picomatch`, `tinyglobby`, `fsevents` | Transform code, bundle modules, process CSS, map source locations, make identifiers, find files and watch changes. Some entries are platform optional. |
| `rxjs`, `tslib`, `cross-spawn`, `tree-kill`, `shell-quote`, `which`, `isexe`, `path-key`, `shebang-command`, `shebang-regex` | Reactive streams, TypeScript helpers and cross-platform command/process management. Used under development tooling where plain shell scripts would need OS-specific treatment. |
| `chalk`, `supports-color`, `picocolors`, `ansi-regex`, `ansi-styles`, `color-convert`, `color-name`, `strip-ansi`, `wrap-ansi`, `string-width`, `is-fullwidth-code-point`, `emoji-regex`, `has-flag` | Format terminal color, detect support and compute printable width. These affect CLI presentation. |
| `yargs`, `yargs-parser`, `y18n`, `cliui`, `escalade`, `get-caller-file`, `require-directory` | Parse command options, find configuration/modules and lay out localized help. A handwritten parser could be lighter but would replace these utilities. |
| `debug`, `ms`, `depd` | Diagnostic logging, durations and deprecation reporting. Their presence is not a deployed telemetry service. |
| `side-channel`, `side-channel-map`, `side-channel-list`, `side-channel-weakmap` | Associate metadata with keys using list, map or weak-map implementations. These utilities support library internals. |
| `call-bind-apply-helpers`, `call-bound`, `dunder-proto`, `es-define-property`, `es-errors`, `es-object-atoms`, `function-bind`, `get-intrinsic`, `get-proto`, `gopd`, `has-symbols`, `hasown`, `math-intrinsics`, `setprototypeof` | Small compatibility functions for built-in objects, binding, prototypes, properties and safe intrinsic access. Targeting only modern runtimes could reduce compatibility layers. |
| `array-flatten`, `inherits`, `is-promise`, `merge-descriptors`, `object-inspect`, `once`, `safe-buffer`, `safer-buffer`, `toidentifier`, `utils-merge`, `wrappy` | Library utilities for arrays, inheritance, promises, object inspection and merging, single-invocation wrappers and byte buffers. Reusing them reduces repeated implementation work but expands the dependency graph. |
| `undici-types` | HTTP client type declarations consumed by Node typings. A type dependency does not imply importing a separate HTTP client. |

For clarity, `@types/*` here covers `chrome`, `cors`, `estree`, `har-format`, `node`, `react`, `react-dom` and `ws`. The two binary families below expand the platform suffixes from this lockfile. Their parent tools select a compatible build. There is no separate TaskPilot implementation for each processor.

- **`@esbuild/`** variants include `aix-ppc64`, `android-arm`, `android-arm64`, `android-x64`, `darwin-arm64`, `darwin-x64`, `freebsd-arm64`, `freebsd-x64`, `linux-arm`, `linux-arm64`, `linux-ia32`, `linux-loong64`, `linux-mips64el`, `linux-ppc64`, `linux-riscv64`, `linux-s390x`, `linux-x64`, `netbsd-arm64`, `netbsd-x64`, `openbsd-arm64`, `openbsd-x64`, `openharmony-arm64`, `sunos-x64`, `win32-arm64`, `win32-ia32`, `win32-x64`, `aix-ppc64`, `android-arm`, `android-arm64`, `android-x64`, `darwin-arm64`, `darwin-x64`, `freebsd-arm64`, `freebsd-x64`, `linux-arm`, `linux-arm64`, `linux-ia32`, `linux-loong64`, `linux-mips64el`, `linux-ppc64`, `linux-riscv64`, `linux-s390x`, `linux-x64`, `netbsd-arm64`, `netbsd-x64`, `openbsd-arm64`, `openbsd-x64`, `openharmony-arm64`, `sunos-x64`, `win32-arm64`, `win32-ia32`, `win32-x64`.

- **`@rollup/rollup-`** variants include `win32-x64-gnu`, `win32-x64-msvc`, `android-arm-eabi`, `android-arm64`, `android-x64`, `darwin-arm64`, `darwin-x64`, `freebsd-arm64`, `freebsd-x64`, `linux-arm-gnueabihf`, `linux-arm-musleabihf`, `linux-arm64-gnu`, `linux-arm64-musl`, `linux-loong64-gnu`, `linux-loong64-musl`, `linux-ppc64-gnu`, `linux-ppc64-musl`, `linux-riscv64-gnu`, `linux-riscv64-musl`, `linux-s390x-gnu`, `linux-x64-gnu`, `linux-x64-musl`, `openbsd-x64`, `openharmony-arm64`, `win32-arm64-msvc`, `win32-ia32-msvc`.

<a id="ch-21"></a>

## 21 · 110 interview questions and 110 follow-ups

Each main question has a model answer, a second question and a response. The questions progress from explaining the product to debugging and defending design choices. Read the question aloud, predict a concrete observation and then check the answer. Section 19 maps the named symbols to files.

### A · Beginner · product and fundamentals

#### Q001 · What problem does TaskPilot solve?

It helps a user carry a multi-part instruction through browser pages while preserving constraints. In booking, `TM` asks for missing details, seeks approval, observes results and pauses when evidence is inadequate. A useful demonstration is a missing seat position followed by a review screen.

**Follow-up — What would you measure?** Completion with the correct constraints, wrong actions, interventions and elapsed time. The repository provides fixtures but no production study.

#### Q002 · Does TaskPilot require a server?

The installed extension can prepare a booking, store its progress and interact with supported tabs independently. The dashboard relay and managed public browser use the local Node server. Provider-backed features also depend on external APIs.

**Follow-up — What can run without an API key?** Local booking preparation, ordinary supported tab commands and explicitly recognized managed plans. A live site still needs network access.

#### Q003 · What is a browser extension?

It is a browser-installed package that declares its entry points and privileges. TaskPilot declares a popup, side panel, options, worker and site scripts in `browser-extension/manifest.json`. Chrome grants specific capabilities to these contexts.

**Follow-up — Why would a normal website struggle?** Browser origin boundaries generally prevent one page from reading the DOM of an unrelated tab.

#### Q004 · What is the difference between the popup and side panel?

The popup is a compact toolbar view and can disappear when focus changes. The side panel can stay alongside the target. Both load `app.tsx` and can read the same worker-owned booking record.

**Follow-up — What happens to text that was never submitted?** A draft held only in component state can be lost. A failed saved instruction has a separate restoration path.

#### Q005 · What does the user approve?

The main approval confirms the prepared booking before site navigation. For visual analysis the user also controls sharing and can approve a particular proposal or authorize eligible automatic selection for this task. `setSeatAuthorization` checks the task context.

**Follow-up — Can data leave before approval?** Yes. A configured text extractor can receive the instruction during preparation.

#### Q006 · What is the difference between TypeScript and JavaScript here?

TypeScript adds compile-time structure to JavaScript. The worker and server use it to express request types and handler contracts. Runtime code is still JavaScript. The dashboard entry `web/main.jsx` uses JS with JSX.

**Follow-up — Can TypeScript prevent malformed provider data?** Only a runtime check such as `BookingRequestSchema.safeParse` can inspect the actual incoming value.

#### Q007 · How do React components communicate with the worker?

The `send` helper sends a typed runtime message. The worker validates and replies. The UI can then request current state. `useExtensionState` also listens for relevant storage changes, so another mounted view can see progress.

**Follow-up — Why refresh after a command?** Intermediate and later task writes can change the record beyond the initial response.

#### Q008 · What is a DOM element in this application?

A DOM element is an object representing part of the document, such as a button or input. The content script extracts a name, state and temporary ID for suitable elements. Those records can be sent across contexts.

**Follow-up — Why does a canvas complicate this?** The canvas can be a single element with hundreds of drawn shapes, so there may be no per-seat button to query.

#### Q009 · What are the inputs and outputs of a booking task?

The input is an instruction with optional screenshot consent and subsequent answers. The output is a stored task with status, activity, decisions and possibly selected seat labels and partial price information. `TaskState` specifies the fields.

**Follow-up — Is the output a ticket?** No. TaskPilot stops for review and does not provide a confirmed ticket or payment receipt.

#### Q010 · Which feature would you demonstrate first?

I would prepare the repository's two-ticket example locally, show the missing position prompt, answer Center and stop at approval. That exposes parsing, persistence and a safety boundary without depending on a changing live site.

**Follow-up — How would you show deeper behavior?** Use the dense-map or booking browser fixture and explain its controlled inputs and assertions.

### B · Chromium, MV3 and React

#### Q011 · Chromium, Chrome, Blink and V8 sound similar. How do they relate?

Chromium is the browser project underlying Chrome. Blink handles web content and layout. V8 executes JavaScript. Node also embeds V8, but provides server APIs instead of a browser document.

**Follow-up — Which technology runs the automation?** Chrome extension APIs control existing tabs. Playwright drives a separately launched Chromium browser on the managed path.

#### Q012 · Why is Chromium a reasonable choice?

The package uses Chrome's side panel, scripting, runtime and tab APIs. The fixtures load an extension in a Chromium persistent context. This makes Chromium a close fit for the existing code, as an inference from the implementation.

**Follow-up — Was it shown to outperform Firefox?** No engine benchmark was found. A Firefox port would require compatibility work and its own validation.

#### Q013 · Why use two Vite builds?

The first bundles three HTML views, the module worker and bridge while copying the manifest. The second emits a classic `content.js` with inline dynamic imports and keeps prior output. A single module format would not meet both current entry contracts.

**Follow-up — What does the VM check prove?** `new Script` verifies classic-script syntax. Browser behavior still needs tests.

#### Q014 · What is an isolated world?

The content script can inspect the shared document while its JavaScript variables are separated from page variables. `inspectCourses` can therefore read links without relying on Classroom's internal application objects.

**Follow-up — Can it trust the link text?** No. The document belongs to the page. The code checks origin, route and course identity as well.

#### Q015 · How does rendering influence automation?

A document can have a completed load event while JavaScript is still rendering candidate controls. TaskPilot observes current text, active state, dimensions and repeated signatures. It sometimes waits for the same answer more than once.

**Follow-up — Which event starts another booking check?** A matching tab update with status complete can invoke `onBookingTabUpdated`. Worker timers also schedule follow-up inspections.

#### Q016 · Why is the extension worker event-driven?

Manifest V3 can suspend idle workers. Top-level listeners receive runtime and tab events, and task data is read from Chrome storage. The popup does not need to remain open to host the workflow.

**Follow-up — What disappears on suspension?** In-memory guards, timers, controllers and the seat preview can be lost.

#### Q017 · What is the role of activeTab?

It provides temporary access to a user-invoked tab under browser rules. The generic observer can inspect an eligible HTTP(S) page, and a screenshot fallback may need an appropriate grant. This limits the need for sweeping host access.

**Follow-up — Does the tabs permission replace it?** Reading tab metadata and injecting or capturing page content are different capabilities.

#### Q018 · Why call the side-panel API before awaiting the relay?

Opening the side panel can require a user gesture. `web/main.jsx:62–76` initiates a direct panel request within the click before the Socket.IO round trip. The worker stores the desired view for a panel that is still mounting.

**Follow-up — What happens when automatic opening fails?** The user can reopen the live panel manually. The booking record has a separate lifetime.

#### Q019 · How does the UI avoid duplicate event handlers?

Effects register named listeners and return cleanup functions that remove them. `Assistant` cleans up storage and tab listeners, and the dashboard removes socket listeners. References must match the registered functions.

**Follow-up — Why use a ref?** A ref can preserve a mutable value like the current status or pending map across renders without initiating a render on every write.

#### Q020 · How does speech recognition handle a correction mid-sentence?

`englishDictation` replaces the preview from the current results rather than accumulating old hypotheses. It waits for final text, and `VoiceInput` verifies the target has not changed before insertion.

**Follow-up — What if the service stops early?** A supported interrupted textarea draft can be offered for explicit partial insertion. An unfinished command does not run automatically.

### C · Booking state and recovery

#### Q021 · Where do you prove the 15-state claim?

Count the distinct alternatives in `E/shared/types.ts:52–67` and follow their writers in `TM`. This covers parsing through cancellation. UI voice phases, browser status flags and booking wait strings are separate mechanisms.

**Follow-up — Is a missing task a sixteenth state?** No. It is represented by an absent record.

#### Q022 · Why separate requirements from approval?

Requirements collect missing values, while approval lets the user review the complete interpretation. `answerRequirement` may ask another question. `approveTask` checks the final prerequisites again before calling `openBookingTab`.

**Follow-up — What is the repair exception?** With an existing booking tab, a corrected requirement can return directly to running for reinspection.

#### Q023 · How does TaskPilot choose the next question?

`criticalFields` is ordered. `missingField` takes the first missing request field. Ticket count precedes seat position because the validity of a list of exact labels depends on the required count.

**Follow-up — Why is budget absent from that sequence?** The current extension handles a supplied total as an optional constraint. The legacy classifier has different rules.

#### Q024 · What if the user answers eleven tickets?

`answerRequirement` checks for a safe integer from one to ten. Invalid input produces an error before saving a replacement answer. The existing question remains pending until a valid value arrives.

**Follow-up — Why check the count again at the venue?** The popup can default to a different quantity or show a stale summary behind it.

#### Q025 · How is a slow model prevented from reviving a cancelled task?

`startTask` stores a controller associated with the task ID. `cancelTask` aborts it. `stillPreparing` checks current ID, status and cancellation before applying results. The first browser-booking test resolves an older response after a fresh request.

**Follow-up — Is every asynchronous path protected identically?** No. The broad `advanceTask` error handler deserves an additional task-ID check.

#### Q026 · How is approval different from Continue?

Approval requires the review state and creates the initial browser tab. Continue expects an existing tab and a user, login or blocked pause. It clears pending messages, handles repairs, focuses the tab and advances again.

**Follow-up — Can Continue complete payment?** There is no Continue transition from payment handoff.

#### Q027 · How is a stale film choice detected?

`chooseDecisionOption` requires the chosen ID to exist in the saved options. It re-inspects the tab and finds a control whose href still matches. If absent it reports a changed page without sending a click.

**Follow-up — How is a valid choice recorded?** A decision entry stores the label, rationale, timestamp and `automatic:false`.

#### Q028 · What is the distinction between price and payment handoff?

Price handoff is a stop for seat and booking review, including a possible optional food route. Payment handoff occurs when the pathname indicates payment. Neither status establishes that money changed hands.

**Follow-up — Can the UI immediately start a new task from both?** Payment handoff is treated as terminal. Price handoff normally needs cancellation to end the current task.

#### Q029 · What if the booking tab closes while waiting?

`onBookingTabRemoved` compares the ID, ignores cancelled and payment-handoff states and otherwise saves failure for that booking. A new task can then be started. Other tabs are irrelevant.

**Follow-up — What if the task was already at price review?** Price handoff is not one of the removal exclusions. A matched close can still record failure.

#### Q030 · What does resumable mean here?

The current task, pending data and selected labels are stored outside React. The panel can reopen and supported pauses can continue after reinspection. This is checkpointed continuation within specific conditions.

**Follow-up — What does it lack for crash recovery?** A startup reconciler, durable scheduling, robust tab rebinding and handling for every interrupted state would be needed for stronger guarantees.

### D · AI extraction, planning and reliability

#### Q031 · How do the two text providers differ?

`api-client.ts` constructs Gemini generateContent and OpenAI chat-completions requests. They use different request envelopes, response fields and credential headers. The code converts both results to the booking schema before local preparation.

**Follow-up — How do they represent unknown fields?** The Gemini format uses empty strings and zero sentinels that are normalized. The OpenAI schema permits null.

#### Q032 · How is a relative date interpreted?

The extraction prompt supplies a date in the configured timezone. `localDate` also computes a local day and applies a relative offset using calendar operations. An explicit date in the request can correct model output.

**Follow-up — How would you test midnight?** Inject or control the clock around a timezone boundary and compare the intended local calendar day with the parsed date.

#### Q033 · What does Zod validate and what remains uncertain?

Zod checks fields, types, limits and refinements such as actual calendar validity. It can reject an out-of-range ticket count. A well-formed valid date can still be a different date than the user wanted.

**Follow-up — Where is meaning checked?** Explicit preference parsing, confirmation of the summary and actual page evidence add semantic checks.

#### Q034 · Does TaskPilot use a model to choose the next booking action?

In the current extension the model helps extract fields and may interpret seat imagery. `advanceTask` contains rule-based branches deciding which action or pause comes next. The older server decision helper is a different path.

**Follow-up — Why does this distinction matter?** It locates the actual authority and avoids implying that free-form model text can click controls.

#### Q035 · How is a transient provider failure handled?

`requestModelJson` retries selected status codes and network failures up to three attempts. With no longer server recommendation the base waits are 400 and 800 ms. The booking path can fall back to local preparation after `ModelUnavailable`.

**Follow-up — What is the difference between attempts and retries?** Three attempts include the original call and at most two repeats.

#### Q036 · How does Retry-After change the policy?

`retryDelay` understands seconds or a date and takes at least the normal backoff. A delay over five seconds causes the current shared helper to stop instead of retrying earlier than requested.

**Follow-up — Does it keep retrying hard quota failures?** Recognized quota or billing signals on 429 terminate this retry sequence early.

#### Q037 · Where does six-attempt jitter occur?

`server/retry.ts` defines capped exponential backoff with random scaling. The older `server/ai.ts:decide` uses it for a network loop inside decision attempts. The managed planner imports `E/ai/model-request.ts` instead.

**Follow-up — Why add jitter in a shared service?** Randomly spreading retries reduces the chance that many clients retry together. This is a design rationale for a possible active-path change.

#### Q038 · What does the managed planner do before calling Gemini?

`explicitPlan` tries a set of recognizable command formats and passes matches through `parsePlan`. A command such as the MDN closest-result example can work without model credentials. Other wording can trigger model extraction.

**Follow-up — Does unrecognized wording always fail safely offline?** If no local plan exists and the server key is missing, it returns a configuration error before browser launch.

#### Q039 · How do you limit a model's ability to invent destinations?

`planSchema` contains fixed site names and supported operations. The code checks the original instruction, constructs a destination from `sites` and validates later result URLs. It never accepts a free-form executable script as a plan.

**Follow-up — What weakness remains?** Substring inclusion is weaker than a complete semantic proof of the user's intended phrase.

#### Q040 · How does TaskPilot manage model context and cost?

It sends bounded task-specific inputs, cropped imagery and relevant prior selections. It records some usage metadata and can avoid calls on local interpretations. There is no visible persistent model conversation required for every page event.

**Follow-up — Can counters verify cost savings?** No. Retries and some verification work are not fully captured. Pricing, a baseline and complete request accounting would be required.

### E · Algorithms and coding · seats

#### Q041 · How would you code an adjacency check?

Group seats by row, deduplicate numbers, sort numerically and slide a window of size k. Check that each next number equals its predecessor plus one. Include prior selected labels and apply constraints before ranking, as in `findBestAdjacentSeatBlock`.

**Follow-up — What can number checks miss?** An aisle can separate consecutive numbers. The visual algorithm also tests physical spacing.

#### Q042 · Why use a set for selected seats?

A poster-like duplicate of a control or repeated observation should not inflate the number selected. `selectedSeatLabels` deduplicates and `requestedSeatCountSatisfied` compares distinct labels with the count.

**Follow-up — Is equal count sufficient for correctness?** No. The workflow checks planned group membership and user preferences before accepting the count.

#### Q043 · How does the DOM scoring function treat row AA?

It folds letters in base 26 with A equal to 1. AA becomes 27. The score heavily penalizes distance from the midpoint of eligible row codes, then considers numeric centering within a row.

**Follow-up — Does row order prove screen direction?** No. Physical front or back requires a reliable screen marker.

#### Q044 · Explain connected-component detection to a beginner.

Treat an image like a grid. Mark pixels that match the expected green. Start from one marked pixel and explore touching marked neighbors. That connected patch has measurable edges, size and density. `readSeatBoxes` tests whether it resembles a seat.

**Follow-up — Why eight neighbors?** Diagonal pixels can remain part of a slightly antialiased outline. Touching shapes can also merge, which is a limitation.

#### Q045 · How would you prove the traversal terminates?

Every push changes a candidate's mask value from unvisited to visited. A visited pixel is never added again. A finite grid therefore bounds the number of pushes, and each popped pixel has at most eight adjacent neighbors.

**Follow-up — What complexity follows?** O(p) for the mask and traversal. Median-size sorting of b candidate boxes adds O(b log b).

#### Q046 · What separates available from selected locally?

A bright green outline has a smaller colored fraction than a filled green block. The detector calculates area over bounding-box area. It rejects uncertain intermediate densities and uses 0.66 as the lower selected threshold after shape tests.

**Follow-up — Why reject fewer than four boxes?** The implementation requires a small set of regular shapes before trusting the pattern. A sparse map may consequently need review.

#### Q047 · How do you avoid selecting two seats across an aisle?

The visual path requires same-row consecutive numbering and, if boxes exist, horizontal gaps from 0.8 to 1.6 box widths with vertical drift at most 0.35 box heights. This rejects many visually distant consecutive labels.

**Follow-up — Is this a universal theater rule?** No. It is a fixture-informed geometric heuristic, and local DOM number matching has different evidence.

#### Q048 · How are image coordinates converted into a browser click?

Add the crop origin to normalized coordinates multiplied by crop dimensions. Convert that full-image point to CSS coordinates using measured horizontal and vertical scales. Validate the region and topmost canvas again before dispatch.

**Follow-up — Why avoid using devicePixelRatio alone?** The captured image dimensions and viewport can differ through scaling or zoom. The measured per-axis relationship is the quantity the mapping needs.

#### Q049 · What is the difference between 0.90 and 0.95?

The visual candidate threshold used by the booking workflow is 0.90. `automaticSeatProposal` requires every proposed seat at least 0.95, a verified box path and the full count. The automatic call also needs appropriate user authorization.

**Follow-up — Do those thresholds mean 95% accuracy?** No. They are comparisons against reported confidence. Calibration would require labeled evaluation.

#### Q050 · How can you defend the 450-seat number at a whiteboard?

Show the two loops in `best-seats-browser.test.mjs`. AA plus A through N gives 15 rows. Each has 30 positions, yielding 450. The test draws the full layout and mocks a small set of model-recognized groups.

**Follow-up — What claim would be too strong?** That the model correctly classified every position or that the algorithm proved a globally optimal selection.

### F · Advanced · visual verification and browser risks

#### Q051 · Which parts of a visual proposal are persisted?

The proposal holds URL, observation identity, image and geometry fingerprints, dimensions, a region index, candidate seats and whether local boxes can verify them. The full review image stays in the worker variable `seatPreview`.

**Follow-up — What if the panel reopens after worker eviction?** Metadata can survive without the image. Refresh or reanalyze and review fresh evidence if needed.

#### Q052 · Why compare both image and geometry?

A resize can change where a previously correct image coordinate lands. A sale can change pixels while layout remains fixed. `selectSeatMapPlan` compares both to detect different classes of stale proposal.

**Follow-up — Does a hash ensure trustworthy interpretation?** It establishes byte equality under the comparison. It cannot prove a seat label, category or authorization.

#### Q053 · What happens when a row label contradicts its seat number?

`validateSeatMapVisionResult` checks row membership, normalized label and number and rejects contradictory labels. The diagnostics wrapper can isolate a bad row if the overall schema was valid and another usable row remains.

**Follow-up — When should the wrapper refuse recovery?** If excluding a row would discard a potentially selected seat, it must preserve uncertainty and fail.

#### Q054 · Why record pendingSeatClick before dispatch?

There is a gap between sending a gesture and confirming its visual effect. Recording intent beforehand allows the next invocation to distinguish a possibly sent gesture from a fresh plan. Rechecking avoids a duplicate toggle.

**Follow-up — Does this guarantee exactly once?** No. A crash can happen before or after actual dispatch. The marker records uncertainty and supports reconciliation.

#### Q055 · How do you handle the site selecting a whole group after one gesture?

After the change, compare all observed selected seats with the approved proposal. The intended seat must be present, prior selections must remain and unexpected seats must be rejected. Update the selected set and skip already selected labels.

**Follow-up — Which test illustrates this?** The legacy group scenario in `best-seats-browser.test.mjs` expects one press for a verified four-seat result.

#### Q056 · What if H16 sells after H15?

The next check no longer finds the expected available box or stable evidence for H16. The worker stops further interaction. The sold fixture expects H15 as the only chosen label from the attempted pair.

**Follow-up — Why not substitute H17?** It may violate adjacency, explicit user constraints or the approved plan. A different group needs fresh evaluation.

#### Q057 · How do you treat a late confirmation?

The read-only path takes fresh images 650 ms apart, requiring stable geometry and pixels. It uses local boxes and the retained plan to rebuild selected labels. It can finish, offer the remaining group or request a new analysis.

**Follow-up — What if no boxes can be read?** A missing detector result is not evidence that the map is clear. The worker asks the user to review.

#### Q058 · How do you defend against clicking an overlay?

The content handler verifies the current route and geometry, requires the point to be within the approved visible region and checks the hit element is a canvas belonging to that region. The worker also takes a capture immediately before dispatch.

**Follow-up — Can the site still change?** Yes. Browser actions and external page updates cannot be made into one atomic transaction by these checks.

#### Q059 · What is the difference between pointer and mouse events?

Pointer events describe a broader pointing-device model. Some canvas libraries still listen for mouse press and release. `dispatchCanvasPointerClick` sends a controlled sequence and suppresses compatibility press/release events when the pointer press is prevented.

**Follow-up — Can synthetic events always replace a human click?** No. Sites may require trusted user input. The code verifies an effect and can stop.

#### Q060 · What information goes to Gemini during visual verification?

A PNG crop, booking fields, original instruction, prior selected labels, geometric hints and sometimes target labels. `analyzeSeatMapWithGemini` checks consent, provider configuration and image freshness before making the request.

**Follow-up — Why is cropping alone insufficient privacy protection?** A crop can still include sensitive text or an overlay, and the prompt itself can contain identifying details.

### G · Backend · messaging and concurrency

#### Q061 · What endpoints does Express expose?

`server/index.ts` mounts static middleware at `/demo` on the local HTTP server. The application interactions are named Socket.IO events. The code does not define a REST booking controller, account endpoint or database-backed task API.

**Follow-up — How would you inspect the transport?** Use the local browser network view to identify the Socket.IO handshake and transport activity, keeping payloads private.

#### Q062 · Why does a booking event return to the dashboard before reaching the worker?

Node owns the relay, but the installed extension is accessible from the permitted web page using the browser runtime API. The server echoes `extension-command` to the originating socket, whose page forwards it to the extension.

**Follow-up — Can the standalone extension skip this?** Yes. Its own React pages send internal messages without Node.

#### Q063 · What prevents a response from updating an unrelated request?

The dashboard creates a UUID and stores a pending entry. The server maps the ID to a timer on that socket. A response must have a known ID and an acceptable envelope before it is returned and consumed.

**Follow-up — Is this authentication?** No. It correlates messages. Origin checks and capability restrictions address other parts of trust.

#### Q064 · What happens if a relay result arrives after 120 seconds?

The timer removes the outstanding server entry and sends a timeout result. A later response for that ID has no outstanding entry to satisfy. The underlying extension may have already acted.

**Follow-up — What should the UI do next?** Fetch current state before inviting a repeated action. Timeouts alone are ambiguous.

#### Q065 · How does Socket.IO differ from raw WebSocket?

It adds named events, acknowledgments, connection management and transport negotiation. `web/main.jsx` uses both emitted events and timed acknowledgments. A generic WebSocket client would need to implement the corresponding protocol.

**Follow-up — Why is plain HTTP also present?** The underlying Node server serves the demo and supports Socket.IO's HTTP-based connection and transport handling.

#### Q066 · Why use both CORS and allowRequest?

The CORS setting describes the intended browser origin for cross-origin HTTP access. The Socket.IO request callback also checks the incoming origin against the exact local dashboard origin. Together they narrow accepted connections.

**Follow-up — Is that a full identity system?** No. The relay has no separate user authentication, session pairing or role-based access.

#### Q067 · How are simultaneous browser runs controlled?

`attachAgent` holds an active controller per socket. It ignores another start while that controller exists. Extension browser commands use window IDs, while the booking tracker uses a single stored record with a per-tab advancement guard.

**Follow-up — Can two clients still exhaust resources?** Multiple sockets can launch independent browsers. A global queue or quota would be needed for shared capacity.

#### Q068 · What does cancellation actually cancel?

The managed socket close function aborts the run and closes the browser. Planner requests use a signal, and browser iteration checks it. Extension booking cancellation stops preparation and marks the task cancelled while leaving its tab open.

**Follow-up — Does cancellation undo a booking-site change?** No. A dispatched click could already have taken effect.

#### Q069 · Why compare active with run inside finally?

An older operation may finish after its cancellation and after another run has started. Checking controller identity prevents the older cleanup from clearing the newer run's controller. `A/session.ts` also checks identity in the timeout callback.

**Follow-up — What similar pattern exists in booking?** `stillPreparing` tests task ID, status and signal before using a provider result.

#### Q070 · Why use Map rather than an array for outstanding commands?

The server needs to find and delete a timer by ID without scanning all active commands. A map expresses that relationship directly and normally offers efficient lookup. Iteration over values also simplifies disconnect cleanup.

**Follow-up — What is a remaining memory risk?** Unbounded arrival rates can create many entries before timers expire. Client-side pending IDs also need careful disconnect cleanup.

### H · MCP, tools and automated browsing

#### Q071 · How many MCP tools are implemented?

The browser server registers four names in a loop over open, search, follow and play. A separate directory server registers `resolve_homepage`. The accurate count is four browser tools and five names across both registrations.

**Follow-up — Can the model call all five freely?** No. Host logic chooses the path and binds the specific operation to an authorized request.

#### Q072 · What does an in-memory MCP transport provide?

The SDK creates a linked client/server pair in the same Node process. The client still discovers and invokes named capabilities through protocol messages. No extra HTTP listener is opened for these tools.

**Follow-up — Is this a sandbox?** No. Process privileges are shared. The handler's checks and the attached capability limit behavior.

#### Q073 · How is a tool call bound to the approved plan?

`runBrowserTool` registers handlers closed over the original plan. Each incoming candidate is parsed, checked against the current tool and authorized action and compared with the parsed expected plan before executing.

**Follow-up — Why parse both sides?** Schema parsing normalizes values such as defaults. Comparing arbitrary unvalidated inputs would be harder to reason about.

#### Q074 · What happens when an MCP result has the wrong format?

`invoke` rejects MCP errors and missing or non-text first blocks. It parses the JSON text and the caller validates the resulting directory or browser schema. A browser result with more than five labels would violate the schema.

**Follow-up — How are connections cleaned up?** Both endpoints are closed with `Promise.allSettled` in a finally block.

#### Q075 · Explain the 85-second and 90-second limits.

The MCP call receives an 85-second timeout. The socket session starts a broader 90-second timer before planning and browser launch. The remaining session time can be less than 85 seconds when the tool begins.

**Follow-up — Does success close the managed window immediately?** No. The active timer is cleared and the browser can remain available until another run, stop or disconnect.

#### Q076 · Why verify a search field before filling it?

A page can contain several plausible inputs. `browse` checks visibility, type, enabled state and whether an enclosing form uses a same-origin GET. It verifies the value and URL after filling before submission.

**Follow-up — How is the submit control checked?** A unique supported button must belong to the same form and have no conflicting action or method override. Other cases can use Enter.

#### Q077 · How does the agent choose the closest result?

`chooseResult` filters eligible destinations, normalizes titles and scores exact-phrase and token overlap. It requires an exact phrase or at least half the unique query words rounded up. An exact phrase outranks a lesser word match.

**Follow-up — Is this semantic search?** It is lexical ranking. Synonyms and intended meaning can be missed without shared words.

#### Q078 · Why can Google search but not follow?

The managed plan schema permits Google for search and excludes it from follow. `contentUrl` limits selected destinations to supported site-specific content. Many Google result links would leave the original origin.

**Follow-up — Can a Google result title still be displayed?** Yes. Search evidence can include visible labels without authorizing a follow operation.

#### Q079 · How are moving results handled?

`browse` rereads the best candidate after a short delay and compares the source URL, destination and label. It allows two reselections before failing on continuing changes. Destination and heading validation happen after opening too.

**Follow-up — What should a regression test change?** Replace a link or label between the first and second read and verify that the obsolete choice is never accepted.

#### Q080 · Does managed browsing share an existing signed-in profile?

The live agent launches a browser and creates a fresh page context. The extension path can instead reuse existing browser tabs. The older `server/browser.ts` persistent profile should not be used to explain the live agent.

**Follow-up — Why use persistent contexts in extension tests?** They let a temporary Chromium profile load the built extension and its worker while remaining separate from an ordinary user profile.

### I · Security, privacy and operational scenarios

#### Q081 · Where are provider keys stored?

The extension has separate local entries in the `apiKeys` object and exposes configured booleans through `publicSettings`. The Node planner reads its own environment. The worker requests trusted-context access on installation and startup.

**Follow-up — What should you show in a demo?** Show provider selection and a configured status. Keep actual keys, raw storage records and request headers hidden.

#### Q082 · Can an external dashboard approve automatic visual seat selection?

The external approval and continue schemas do not accept `autoSelectForTask`. The direct privileged seat-selection and plan-approval messages are internal. External start can still carry a consent flag, and normal approved DOM actions can select seats.

**Follow-up — Why distinguish consent from authority?** Permission to analyze an image and permission to perform a particular gesture are different decisions.

#### Q083 · What happens if a model proposes a valid but unintended action?

The host checks schema and semantics against the original request. The MCP handler also compares the operation with the previously authorized plan. In booking, the worker selects permitted actions from current state and evidence.

**Follow-up — Can the application prevent every misunderstanding?** No. Text ambiguity, plausible wrong model fields and misleading page evidence remain risks.

#### Q084 · What checks guard login and payment pages?

Content and worker logic use sensitive field signals, route patterns and control names. Managed observation also checks visible password and one-time-code fields. The booking path pauses or hands off for manual completion.

**Follow-up — What are the limits?** Unusual controls, localization and dynamic or embedded content can escape heuristic detection. The user must supervise.

#### Q085 · How does the Classroom lookup protect account context?

The worker selects a suitable tab and preserves a numbered account prefix. The injected function checks the exact expected URL, same origin and course link shape, and it ignores conflicting account prefixes when an account is known.

**Follow-up — Does it download assignments?** The implementation inspects visible course links and opens a selected course. No assignment retrieval or submission integration was found.

#### Q086 · Why is a debug fixture still sensitive after sanitization?

`snapshot-dump.ts` removes selected elements and patterns such as emails, long numbers and code-like text. Other identifiers can survive in visible text or URL paths. A sanitized clone is still derived from a potentially private page.

**Follow-up — What is a better demonstration fixture?** Use synthetic HTML containing invented course IDs, ticket labels and no real personal data.

#### Q087 · How is the Windows capability constrained?

A display name must pass validation and previously appear in the socket's match list. A fixed PowerShell program resolves a fresh unique app identifier, checks the shell entry and asks for native confirmation. The client cannot submit an arbitrary executable path through this interface.

**Follow-up — What is the observable success?** Windows accepted a launch request. The app's contents and successful startup are unverified.

#### Q088 · Does limiting navigation to one origin isolate all network traffic?

No. The managed route checks intercepted navigations and verifies page URLs. A page can still load resources through other mechanisms. A hostname syntax check also cannot guarantee where a network name ultimately resolves.

**Follow-up — What would a hosted design need?** Independent network policy, isolated browser workers, authenticated sessions, destination controls and resource quotas.

#### Q089 · Where can sensitive information remain after cancellation?

The task record can still contain the instruction, activity, labels, decision metadata and status. The open site can retain its own selections. Session records and saved shortcuts have separate lifetimes.

**Follow-up — What improvement would you propose?** An explicit data-removal flow, retention settings and clear explanations of what remains under the external site's control.

#### Q090 · What is the defense against an unauthorized result supplied by a page?

Sender checks limit which page can issue messages. The relay validates a response envelope and outstanding ID. The worker's actual site interactions check page identity and content. These controls have different coverage.

**Follow-up — Does a matching ID prove the result is true?** No. Correlation is not attestation. Sensitive decisions should rely on independent worker observations and narrow external privileges.

### J · Coding, test strategy and debugging

#### Q091 · Write the logic for the earliest eligible show without sorting.

Scan eligible shows once. Track the minimum minute value and a list of candidates at that minimum. Replace the list on a smaller time and append on equality. Keep venue, date, selected-show handling and stable-snapshot checks around that operation.

**Follow-up — How does this differ from the source?** `findShowtimeOptions` currently sorts. The proposed scan reduces selection to linear time if no ordered list is needed.

#### Q092 · How would you implement a safer state writer?

I would carry an expected task ID and revision with each proposed update. A single writer would reread and reject mismatches, validate the next event and persist a new revision before acknowledging it. This would be a change to the present whole-object writes.

**Follow-up — Is a read followed by set automatically atomic?** No. Writers need serialization or a transactional primitive for a reliable compare-and-update operation.

#### Q093 · How would you test the model retry policy quickly?

Inject a fetcher that returns a transient error followed by success and a fake wait that records milliseconds. Assert request equality, retry count, delay values and cancellation. `extension-ai.test.ts` exercises this kind of behavior.

**Follow-up — What negative case matters?** A provider authorization failure or long cooldown should not run all attempts or repeat a browser action.

#### Q094 · The page shows a ticket count of two and a background edit button shows four. What now?

Check `selectedSeatCount`. Highlighted popup controls and active slider values have priority over the old summary. If multiple active values conflict, the function yields unknown and the workflow should pause or wait.

**Follow-up — Which regression file applies?** `extension-booking-selection.test.ts` contains popup quantity and stale-summary cases.

#### Q095 · A user says the wrong film was opened. How would you investigate?

Compare the original instruction, prepared title, selected event ID, route slug and heading evidence. Review `bookingMovieTitle` corrections and `findExactMovieLinks` deduplication. Recreate the scenario with similarly named sequels and distinct event IDs.

**Follow-up — What should the test assert?** The incorrect event must never be clicked and any genuine ambiguity must become a choice or pause.

#### Q096 · The extension was rebuilt but a tab still behaves like the old version. What is the likely cause?

Check the loaded output path and extension version, reload the extension and refresh the target page. An existing document can retain a stale content-script context or lack a receiver. The bridge only recovers certain missing-receiver failures.

**Follow-up — Why compare bundle hashes?** They differentiate a stale loaded distribution from a behavioral bug in the current source.

#### Q097 · How would you reproduce a canvas race without a real booking?

Use a synthetic canvas, mock the provider, record gesture labels and delay repaint after the first click. Verify that the pending marker survives the initial uncertainty and the recheck observes the change without another gesture.

**Follow-up — Which assertion best protects against accidental toggling?** Check the number and identity of recorded gestures, in addition to the final selected labels.

#### Q098 · What is the evidence for 192 passing test entries?

The default suite reported 128, the separate agent group 15, Classroom 13 and the other browser scenarios 36. They cover 25 distinct files. Node includes nested entries, so the count should be reported with that qualification.

**Follow-up — Why does the résumé say 190?** That earlier figure has no matching run supplied. A previous revision could differ, but its exact count is unverified.

#### Q099 · Why is a passing test suite different from coverage?

A passing result means executed assertions held in their test environment. Code coverage measures executed statements, functions or branches. Neither establishes accuracy on every real page. The review collected test totals without instrumentation percentages.

**Follow-up — How would you prioritize missing tests?** Focus on interrupted gestures, concurrent writes, malformed stored state, permission denial and changing markup.

#### Q100 · How would you profile a slow booking?

Measure elapsed time for parsing, waiting for a page, observation, capture, model inference, verification and human decisions separately. Repeat against controlled fixtures and compare median and tail latency before changing code.

**Follow-up — What is a plausible local bottleneck?** Repeated box scans, canvas conversion, image hashing and DOM layout reads are candidates to profile. No measured winner is established.

### K · System design, technology choices and ownership

#### Q101 · How would you add another ticket site?

Start with a second adapter behind `TaskAdapter`. Define site-specific observation, matching, safe action and verification contracts. Update the literal adapter typing, host permissions, routing and UI deliberately. Require fixture coverage for approvals and handoffs.

**Follow-up — Is the registry alone enough?** No. BookMyShow assumptions also appear in task typing, page logic and the worker's site-specific commands.

#### Q102 · How would you support multiple concurrent bookings?

Replace the sole current-task key with indexed records, route messages by task ID and bind each booking to a tab and window. Serialize updates per task and prevent conflicting use of a tab. This is a proposed redesign.

**Follow-up — What else must be scoped?** Consent, proposal previews, timers, cancellation controllers and UI selection must all follow the right task.

#### Q103 · How would you scale managed browsing to many users?

Budgets should be assigned per authenticated user. A bounded queue would schedule isolated browser workers with timeouts, resource limits and session-owned results. Local desktop capabilities should remain outside a shared agent service.

**Follow-up — Why are multiple Node replicas insufficient?** The current browser handle and socket run state live in a single process and do not automatically move across replicas.

#### Q104 · How would you make worker restart recovery more reliable?

Persist a versioned checkpoint and expected effect, then reconcile incomplete tasks on startup or the next command. Check current tab, document and site evidence. Require confirmation when an interrupted action's outcome is ambiguous.

**Follow-up — What should never be restored from storage as unquestioned truth?** A stale DOM element identity, a claimed available seat or a pending click's outcome.

#### Q105 · What trade-off does the hybrid model-and-rules approach make?

The model helps interpret varied language and visual labels. Rules enforce known constraints and verification. This reduces unrestricted autonomy but creates maintenance work for new wording, changing pages and provider differences.

**Follow-up — When is local parsing preferable?** For clear supported commands it avoids provider latency, credentials and sending the instruction off-device.

#### Q106 · Would you replace the current state machine with a library?

First separate transition logic from browser effects and add table-driven tests. A state-machine library could then make guards and impossible transitions more explicit. The present code keeps site rules close together but is hard to audit centrally.

**Follow-up — Which defect would you address first?** Review stale writes and ambiguous operation recovery before a framework migration.

#### Q107 · How would you assess seat-selection quality?

Construct labeled examples across different categories, layouts, gaps, colors and zoom levels. Compare eligible groups, wrong selections, manual handoffs and latency for the existing and proposed algorithms on exactly the same fixtures.

**Follow-up — Why count manual handoffs separately?** A conservative algorithm can reduce wrong picks by declining more cases. Reporting only successful picks hides that trade-off.

#### Q108 · How would you explain a shared implementation at an interview?

Describe a specific input, the contract across modules and the change you can personally demonstrate. For example, a provider parser passes a validated request to the workflow. Attribute each side only after confirming who implemented it.

**Follow-up — What evidence would help?** A reviewed change, a design note, a test you can reproduce or a teammate-confirmed pairing record.

#### Q109 · How do you defend the proposed 50:50 split?

The proposed equal split cannot be measured from Git. Broad commits cross module boundaries and important current files are untracked. Present verified responsibilities and shared outcomes without translating commit counts into effort.

**Follow-up — Does three recorded author identities prove three developers?** No. Identities and human contributors do not necessarily map one-to-one.

#### Q110 · What would you identify as the hardest engineering problem?

A defensible project-level example is determining whether a delayed action actually succeeded. The pending label, fresh capture and read-only reconciliation solve part of that problem. The remaining challenge is recovering safely across a worker interruption or concurrent update.

**Follow-up — How would you close the answer?** Show the late-confirmation fixture and its one-gesture assertion, then explain the next recovery test. Attribute personal work only if you can substantiate it.

### Turn the bank into a practice interview

Use one question per round. Answer without notes for one minute, take the follow-up, then open the cited code. Score your answer against the listed evidence. This is a suggested practice routine.

| Round | Main question | What a convincing answer contains |
| --- | --- | --- |
| Explain | Q001 or Q009 | A concrete input, user approval and an accurate description of the last observable result |
| Draw | Q062 or Q074 | The correct caller, callee, payload and cleanup path, including which calls stay in memory |
| Derive | Q045 or Q050 | A derivation of the bound or seat count and the limit of the evidence |
| Debug | Q025 or Q058 | A timeline of the delay, the saved marker and the observation that permits progress |
| Challenge | Q037 or Q098 | Exact active import path or test group arithmetic and a correction of the misleading claim |
| Design | Q102 or Q104 | A proposed extension, the new failure it introduces and one regression test |
| Attribute | Q108 or Q109 | A verifiable personal contribution and a clear statement of what was shared |

**Self-check.** Give yourself one point each for a correct mechanism, a named source, a failure case and a precise limit. Revisit any answer that lacks one of these. This exercise is for study and carries no claim about interview outcomes.

<a id="ch-22"></a>

## 22 · Whiteboard drills and revision sheet

### Three coding drills with worked solutions

**Drill 1 · Consecutive numbers.** Input [4,5,7,8] and count 2. Return [[4,5],[7,8]]. The following teaching function assumes a single row of positive available seat numbers. It illustrates the window idea in `E/shared/seat-selection.ts`, omitting the actual application's label, availability and position checks.

```ts
function consecutive(numbers: number[], k: number): number[][] {
  if (!Number.isInteger(k) || k < 1) return [];
  const a = [...new Set(numbers)].sort((x, y) => x - y);
  const result: number[][] = [];
  for (let i = 0; i + k <= a.length; i++) {
    if (a[i + k - 1] - a[i] === k - 1) result.push(a.slice(i, i + k));
  }
  return result;
}
```

Deduplication plus numeric sorting ensures every step increases by at least one. For k items there are k−1 gaps. If the last minus first equals k−1, each gap must equal one. A greater difference implies a missing number. This proof depends on distinct integers. Without deduplication, [4,4,6] passes the endpoint test for three despite the gap. Time is O(n log n + outputs × k) assuming expected set lookup.

**Drill 2 · Earliest show and ties.** This proposed one-pass helper assumes filtering has already removed wrong venues, dates and disabled controls. It preserves every earliest option for manual selection.

```ts
function earliest<T extends { minutes: number }>(rows: T[]) {
  let best = Infinity;
  let ties: T[] = [];
  for (const row of rows) {
    if (row.minutes < best) {
      best = row.minutes;
      ties = [row];
    } else if (row.minutes === best) {
      ties.push(row);
    }
  }
  return ties;
}
```

After each iteration, `best` is the smallest minute value seen and `ties` contains exactly the rows at that time. Empty input returns empty. For [1150,1080,1080] the last two rows tie. One pass is O(n), with O(n) worst-case tie storage. The actual implementation sorts and also checks stable evidence and prior selection.

**Drill 3 · Handling a lost reply.** For a stored pending label H15, predict the next step before reading the answer.

| Fresh evidence | Safe interpretation and existing response |
| --- | --- |
| Two captures differ | The map is changing. Retain uncertainty and review. |
| Stable map, no usable local boxes | No trustworthy color reading. Manual review. |
| Stable clear map with readable boxes and no prior selections to reconcile | Clear pending and request a new analysis. |
| Stable map, matching plan and just H15 selected for two | Update the proposal and ask for review of the remainder. |
| Stable map, matching plan and H15/H16 selected | Save labels and hand off for review. |
| Unexpected extra selection | Stop and reconcile manually. No automatic replacement group. |

### Glossary

| Term | Plain meaning in this project |
| --- | --- |
| Adapter | Named set of operations for one type of task. |
| Agent | Software that connects a goal to bounded observations, actions and outcomes. |
| API | A program's defined way to request a service or capability. |
| ARIA | Accessibility attributes giving labels, roles or control state to assistive technology and observation code. |
| Assertion | Executable expectation in a test. |
| Asynchronous | Work can complete later, allowing other events to be handled meanwhile. |
| Backoff and jitter | Waiting progressively longer, and adding random timing variation. The live helper uses backoff without jitter. |
| Browser context | Playwright session boundary for state such as cookies. |
| Canvas | An HTML drawing surface. Its pixels may have no corresponding DOM elements. |
| Checkpoint | Saved task information used to decide how to continue. |
| Closure | A function retaining access to surrounding variables, such as one socket's browser handle. |
| Concurrency | Multiple tasks in progress during overlapping time intervals. |
| Connected component | A connected patch of pixels or vertices found by traversing neighbors. |
| Consent | A recorded decision to allow a specified use, such as sending a map crop to Gemini. |
| Content script | Extension code running alongside a webpage with access to the shared DOM. |
| CORS | Browser rules and HTTP headers controlling certain cross-origin access. |
| CSS pixel | Coordinate unit used by DOM geometry. A screenshot may contain several image pixels per CSS pixel. |
| DOM | Browser object tree representing the current document. |
| Event loop | Runtime mechanism for running callbacks and promise continuations as work becomes ready. |
| Fingerprint | Representation used to compare evidence, such as an image digest or a geometry serialization. |
| Fixture | Controlled data or a synthetic page for repeatable testing. |
| Guard | Condition required before an operation or state change. |
| Handoff | A stop where a human reviews, authenticates or takes responsibility for the next step. |
| Hook | A React API for state, subscriptions, refs or related component behavior. |
| Idempotence | Repeating an operation has the same effect as doing it once. Seat toggles may lack this property. |
| IIFE | Function expression executed immediately, used to package the classic content script. |
| IPC | Interprocess communication. Browser messaging bridges execution contexts without sharing live objects. |
| JSON | Text representation for structured data. |
| Locator | Playwright description of how to find an element. An element handle refers to a specific instance. |
| MCP | Model Context Protocol, used here to discover and invoke locally registered capabilities. |
| Middleware | Handler in an HTTP request chain, such as Express static serving. |
| MV3 | Manifest V3, the extension platform model used here. |
| Origin | Scheme, host and port considered together. |
| Promise | JavaScript representation of an eventual result or failure. |
| Race condition | Outcome depends on the order of asynchronous events. |
| Redaction | Masking selected sensitive patterns before displaying or storing data. |
| Schema | Rules for acceptable data shape and values. |
| Serialization | Turning structured information into a transferable representation. |
| Service worker | Event-driven extension background program with no target page DOM. |
| Sliding window | A fixed-size contiguous subset moved through a sorted list. |
| Socket | Here, a logical client connection used for named events and acknowledgments. |
| Token | Model-specific unit of input or output used in processing and usage accounting. |
| Trust boundary | Point where information crosses from one authority or environment into another. |
| Viewport | Visible browser page area used for geometry and pointer coordinates. |

### High-priority rehearsal

Rehearse Q001, Q005, Q016, Q021, Q025, Q030, Q037, Q041, Q045, Q049, Q050, Q054, Q062, Q071, Q073, Q082, Q098, Q104 and Q109. For each, say what the user intends, which function owns the decision, what evidence is required and how the system responds if that evidence is missing.

### Correct these common mistakes

| Avoid saying | Use this precise explanation |
| --- | --- |
| “The AI books and pays for tickets.” | “The extension assists preparation and seat selection and stops for review before payment.” |
| “The Node backend controls my logged-in Chrome.” | “The installed extension uses current tabs. The managed agent starts an isolated Chromium browser.” |
| “Every operation calls Gemini.” | “The extension and server both have local paths. The configured model helps with specific interpretation tasks.” |
| “We use OpenAI for the visual map.” | “This version requires Gemini and scoped screenshot consent for the visual path.” |
| “Every action has six retries.” | “The active shared model helper has three total attempts. The six-attempt jittered logic is in older server code.” |
| “There are exactly four MCP tools in total.” | “There are four browser tool names and a separate homepage resolver.” |
| “The default test suite runs 190 tests.” | “The default ran 128. Four disjoint groups reported 192 passing entries including nested tests.” |
| “The model recognizes all 450 seats.” | “The simulation draws 450 positions and supplies a subset of model candidates for validation.” |
| “Local storage guarantees recovery.” | “A saved record supports particular recovery paths. An interrupted worker can lose timers and images.” |
| “We use SQLite for the current booking.” | “The extension owns the current record in Chrome storage. No active SQLite booking path was found.” |
| “We can guarantee a final price.” | “A known category price supports a subtotal check. Unknown fees and taxes remain for review.” |
| “Git proves equal contribution.” | “We can identify changes and related files. Equal effort and ownership require additional evidence.” |

### Last-minute cheat sheet

**One sentence.** TaskPilot converts a request into limited, verified browser steps with an explicit user handoff.

**Draw three paths.** Popup/panel → worker → content script → BookMyShow. Dashboard → socket relay → dashboard → worker. Dashboard → Node session → validated plan → in-memory MCP → Playwright.

**Say the booking sequence.** Parse → ask missing fields → approve → open → observe → act once → verify → choose, pause or hand off. Mention pending labels, site checks and task-specific consent.

**Remember the numbers with their units.** 15 booking statuses. 1–10 tickets. 2,000 booking characters. 500 managed instruction characters. 180 query characters. Three active inference attempts. 400 and 800 ms ordinary waits. 0.90 visual candidate and 0.95 automatic confidence checks. Four browser tools plus one resolver. 85-second tool timeout, 90-second active session, 120-second relay timeout. 15 × 30 simulated positions. 128 default and 192 total passing runner entries on this review.

**Name the files.** `TM:159` starts. `TM:337` approves. `TM:993` advances. `TM:611` reconciles. `E/ai/seat-grid.ts:11` finds boxes. `E/ai/seat-map-vision.ts:578` ranks visual candidates. `E/shared/seat-selection.ts:380` ranks buttons. `A/planner.ts:24` checks intent. `A/mcp.ts:51` binds tools. `A/browser.ts:43` executes. `server/index.ts` relays.

**Choose one failure story.** A slow site makes a click uncertain. The worker stores the label before sending it. Instead of repeating a possible toggle, it compares fresh images, verifies selection or returns to human review. Cite `test/best-seats-browser.test.mjs`.

**End honestly.** Explain what the fixtures prove, name one limitation and identify the personal change you can actually substantiate.
