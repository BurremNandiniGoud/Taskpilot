# Browser agent and local MCP tools

## Open websites and Windows apps

Use **Open python.org** or **Open https://example.org/CourseA**. A literal public HTTPS address opens directly in your browser and preserves the path, query and fragment. The launcher does not forward these addresses to Gemini. Check the address before opening it. Private network access is not isolated by this feature.

For **Open VS Code** or **Open Calculator**, TaskPilot looks up matching Windows Start menu names. Select a match and approve the Windows confirmation dialog. Use **Open GitHub desktop app** to request an installed version of a known website. The result confirms that Windows received a launch request. It does not inspect the opened application's contents. The launcher accepts no file paths or command arguments. Some Start menu entries cannot be resolved through the Windows Apps folder.

For an unfamiliar website name, use the offered search link or enter the correct homepage and choose **Save and open homepage**. TaskPilot stores only the HTTPS origin for this nickname in browser local storage. Repeat the command to open it directly. Use **Forget shortcut** after opening to remove the saved association.

The parser is in `web/open-command.ts`. The local backend in `server/agent/windows.ts` uses a fixed PowerShell program, checks a single installed application by name and identifier and requires confirmation. The browser cannot supply executable paths. Only use the development server on a trusted computer.

## Find a signed-in Classroom course

After updating the extension, reload TaskPilot from `dist` in `edge://extensions`
or `chrome://extensions` and refresh the local dashboard and Classroom.
Check for extension version **0.3.9** or later. The connector recognizes the student
home page at `/h/st` and numbered account paths such as `/u/2/h/st`.
For **Open CN class**, a visible title like `CS306L_CN_Fall2026` takes priority
over initials inferred from other titles. If several classes match equally,
choose one in Classroom.

In Edge or Chrome, reload TaskPilot after every extension build. Select **Browser agent** or **Movie booking** in the popup, then **Live panel** to open that view beside the current tab. The dashboard also has an **Open live panel** button.

Open Classroom with your school account and keep that tab active. Try **Open CN class** or **Show my classes**. The side panel follows the active site, shows lookup progress, and lets you stop a lookup or retry. The extension prefers the active Classroom tab, preserves numbered Google account paths and waits for sign-in for up to about 90 seconds. If the class list appears but no title matches, choose a visible course in the Classroom tab. Use the full title when an abbreviation is ambiguous.

The panel also supports opening named sites, public HTTPS links and searches such as **Search Google for Python tutorials**. It does not continuously read unrelated tabs. The extension stores the last lookup status for the browser session. Use the local web app for the separate managed Chromium and Windows workflows.

## Play a video in the current window

Select **Browser agent** and enter “Open YouTube and play Python tutorials”. Use **Open in new tab** on the dashboard or **Run** in the popup or panel. The extension opens a fresh tab in the same window. The service worker continues the lookup if the popup closes and reports progress to that window's side panel. With no extension installed the dashboard opens results for manual selection.

With YouTube active, dictate or type **Search for Butta Bomma song and play it** and select **Run**. On another site, name YouTube in the command, for example **Play Butta Bomma song on YouTube**. TaskPilot asks for optional access to www.youtube.com for playback. Ordinary searches work without that access.

TaskPilot checks the results twice, opens an individual matching video and waits for at least a second of playback outside ads. If the browser blocks playback, press **Play** in YouTube. **Stop YouTube lookup** cancels pending steps and leaves any open video under your control.

Load the built `dist` folder as an unpacked extension in Edge or Chrome. If already installed, reload it and approve the Classroom and local web permissions. Refresh the TaskPilot page. Use **Open Google Classroom and view my CN classroom** or **Open Computer Networks in Google Classroom**. Click **Find and open class**.

This operation uses the browser extension directly. It reads visible course links in the new Classroom tab, matches whole words or initials, waits for a stable match and checks the resulting course route. Multiple matches appear in a chooser inside Classroom. Close the tab to stop. If prompted, sign in and retry. No course list is sent to the web server or Gemini. This does not read assignments or submit work.

Run `node --test test/classroom-browser.test.mjs` with the local web app running and the extension built. It uses a temporary browser profile and simulated Classroom pages.

## Open an app in your browser

Choose Browser agent, type **Open Google Classroom** and press **Open in new tab**. You can also choose the Classroom shortcut to fill the instruction. Other examples include **Open Gmail**, **Open Google Drive**, **Open GitHub** and **Open example.org**. Use **Open Classroom assignments** for the to-do shortcut. The latter uses account slot zero, so check the active account in Google.

The new tab uses your own browser session. Sign in directly with Google if asked. The status confirms that TaskPilot requested navigation. It cannot confirm what loaded in a separate origin or read your assignments. If popups are blocked, use the link displayed below the status. Check the spelling of any domain you supply. Only plain HTTPS homepages are accepted for unlisted domains.

## How the local MCP tools work

The installed TypeScript SDK is the v1 package `@modelcontextprotocol/sdk`. The earlier design guide's v2 examples use different imports. Follow `server/agent/mcp.ts` for the working code.

1. `web/launch.ts` matches app names and domain commands. The UI reserves a blank tab during the click, so the later asynchronous response can navigate it.
2. `server/agent/session.ts` handles local launches before the Gemini planner. The MCP client and application directory server connect over linked in-memory transports. The client lists tools and calls `resolve_homepage`. Both host and UI check the returned destination.
3. For public browsing, Gemini produces a constrained plan. The host selects the matching MCP browser tool from `browser_open`, `browser_search`, `browser_follow` and `browser_play`. The server checks the arguments against the authorized plan before invoking Playwright.
4. Connections close after each invocation. Cancellation, session expiry and disconnect are handled by the socket session. There is no additional network listener, third-party MCP server registration or Google account authorization.

Run `node --test test/agent-mcp.test.ts test/browser-agent.test.ts test/browser-follow.test.ts` on Node 26. The tests use fixtures and local MCP requests. Use `npm run typecheck` to check both TypeScript configurations.

## Search and open a result

Select **Try a multi-step example** or enter “Search YouTube for Python tutorials and open the closest result”. You can also request “open the first result”. YouTube runs in the current Chrome window. For the separate Playwright workflow, try “Search MDN for Array and open the closest result” and expand Activity.

Gemini extracts the site, literal query and requested selection. The server checks the opening instruction independently. The browser reads up to 60 visible link candidates. `server/agent/results.ts` restricts destinations to YouTube watch pages, English Wikipedia articles and MDN documentation. Google remains search-only because its results commonly lead to other sites.

First means the first eligible link. Closest prefers an exact phrase, then matching query words, with ties in page order. This score measures title overlap only. The agent can scroll twice and reselect twice after changes. It rechecks the URL and title before navigating, then verifies the destination and visible heading. A direct Wikipedia article can satisfy a matching search. Opening a video alone does not verify playback. For explicit playback, try “Open YouTube and play "Butta Bomma telugu" song”. The play action checks the video ID, excludes ads from verification, and requires at least one second of playback progress. Audio volume is not checked.

Run `node --test test/browser-agent.test.ts test/browser-follow.test.ts` on Node 26 to exercise the browser fixtures, including a result that changes during selection.

The local web app supports opening a homepage or searching a public site. This is the first working slice of the architecture in [the design review](TaskPilot-Guide.html). The original review describes the earlier snapshot.

## Try it

1. Use the project's existing Node.js setup. Run `npm install` and `npx playwright install chromium` if the project and browser are not installed.
2. Set `GEMINI_API_KEY` in the local, ignored `.env`. Optionally set `GEMINI_MODEL` to a model available to your account. Extension settings are separate.
3. Run `npm run dev` and open http://127.0.0.1:5173. Choose **Browser agent**. No extension ID is needed.
4. Try “Search MDN for Array and open the closest result” and select **Run in separate browser**.
5. Check the resulting URL and visible titles. Close the managed browser from the panel when finished. Disconnecting the web client ends the session.

Only use public information. Local app and domain launches skip Gemini. Other instructions may reach Gemini. The selected search site receives the search query. The agent does not send screenshots, page text or your regular browser profile to Gemini. Run only on a trusted local machine. The development relay checks the browser origin and has no separate user authentication.

## Trace a request

- For recognized YouTube commands, homepages and simple searches, `web/main.jsx` sends `RUN_BROWSER` directly from the click. The extension checks the sender, derives the window from the dashboard tab, and parses the command again. The popup and panel share the same worker. Only the extension receives video titles and playback status.
- The steps below describe **Run in separate browser**.
- `web/main.jsx` emits `agent:start` and listens for `agent:update`. Movie booking continues through the original extension relay.
- `server/index.ts` attaches `server/agent/session.ts` per socket. One active run per socket has a 90-second limit. Cancel, disconnect and timeout abort the request and close the isolated browser.
- `server/agent/planner.ts` uses Gemini once to extract an open or search operation. Zod rejects invalid structures. Code checks the site and literal query against the instruction. The model cannot supply an arbitrary URL or JavaScript.
- `server/agent/browser.ts` opens the configured origin, checks the page, finds a visible search field and verifies the input. It clicks a recognizable search button or presses Enter. Successful searches require a matching URL query and visible result titles, or a matching English Wikipedia article heading.

## Limits and debugging

The workflow uses predefined search actions. It cannot yet choose arbitrary tools, replan across websites, handle private accounts or persist tasks. A verified search establishes page evidence only. It does not rank results. Localized controls, consent screens, changing markup and redirects can prevent verification. Navigation checks are not a network sandbox.

On Node 26 run `node --test test/browser-agent.test.ts` for browser fixtures. With older supported Node versions use `node --import tsx --test test/browser-agent.test.ts`. These tests use intercepted HTML and simulated plan data. Run `npm run typecheck` for both compiler configurations. The existing `npm test` suite separately rebuilds the extension and tests booking regressions.
