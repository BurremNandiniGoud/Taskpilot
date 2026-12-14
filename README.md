# TaskPilot

## Standalone Chrome extension
1. Install the project dependencies with `npm install`.
2. Run `npm run build`, then `npm test`.
   To keep an existing `dist/` untouched during validation, set
   `TASKPILOT_BUILD_OUT_DIR` to a new isolated output directory first; the build
   and manifest tests use that directory.
3. Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**.
4. Select the generated `dist/` folder (not the `browser-extension/` source folder, which contains unbundled TSX). This extension runs in Chrome and does not
   require the local dashboard, backend server, or a separately launched browser.
5. Open **Settings**, choose **Google Gemini** or **OpenAI**, enter that provider's API
   key, and save it. The keys are stored separately in trusted Chrome extension storage
   and used only by the extension service worker.
6. Enter a request in the popup or side panel. Review the parsed booking details and
   approve before TaskPilot opens BookMyShow.

### Development-only page snapshot dump
To capture a local fixture from a BookMyShow seat-map page, run
`npm run build:extension:dev`, then reload the unpacked `dist/` extension in
`chrome://extensions`. Open TaskPilot's side panel on the seat-map tab and choose
**Dump page snapshot**. The command downloads a JSON inspector snapshot and a
sanitized HTML page-region fixture. It removes scripts, links, form values and
query strings, and masks emails, phone numbers and OTP-like text. The HTML scope
uses the page's semantic `main` region when available, otherwise the body; inspect
the fixture before sharing because other identifying page text may remain.
Production builds do not include this command.

The extension displays live task activity and can focus the BookMyShow tab. Before
opening the site, it asks for a showtime range and seat category when they are missing.
It selects the earliest visible show in that range and, when the seat map exposes
accessible seat controls, chooses an adjacent available block near the row center.
TaskPilot may scroll or adjust browser zoom to inspect the map; if it cannot identify
the requested category or seats safely, it asks you to handle that step manually.
It recognizes BookMyShow city route codes such as `hyd`, remembers the verified city
when later booking routes omit it, and pauses if a ticket, seat-map, or food route shows
a date different from the requested date. On the optional food-and-beverages page, it
asks you to review the show and seats and stops before checkout or payment.
It stops after seat selection and before checkout or payment, and does not bypass
CAPTCHA, queues, or access restrictions. The live BookMyShow showtime and seat-map
flow has not been end-to-end verified.

The extension also has a read-only observation path for the user-authorized active
HTTP(S) tab, using temporary `activeTab` access rather than broad site permissions.
Screenshot sharing consent is off by default, scoped to a task and the selected AI
provider. The current build records that choice and includes a gated local capture
helper, but screenshot capture is not connected to the task flow and no screenshots
are uploaded to an AI provider yet.

## Legacy local prototype
The local dashboard and backend remain available separately for development/testing.
They are not required by the standalone extension.

### Run on Windows
1. Install Node.js 24 LTS (22.13+ works).
2. Create a Google AI Gemini API key and enable Gemini API access.
3. Double-click `start.bat`. Set `GEMINI_API_KEY` in `.env` when Notepad opens.
   Open http://127.0.0.1:5173 (refresh if it opened early).
4. Try: `Book 2 Gold tickets for Sky Harbour at 7 PM today, under ₹800.`
   The bundled demo site should end in a handoff at "Proceed to pay".

Tests: `npm test`

Gemini retries transient overload/network failures up to six attempts with capped,
jittered backoff. If Gemini returns an invalid decision, TaskPilot reports the validation
problem and offers **Retry Gemini**; the current page is re-inspected without replaying
the previous browser action.

Task requirements and progress are stored with the task. TaskPilot asks for missing
movie, city, date, and ticket count; it asks for a budget only when the instruction
requests a limit but omits its amount. Optional time and seat preferences use the
central defaults in `server/booking-defaults.ts` (17:00-22:00, Gold, adjacent seats).
Change the available defaults from the dashboard's **Settings** panel; they persist in
the local TaskPilot database and are not uploaded with the source repository.
When the page presents structured show candidates, TaskPilot filters by availability
and budget, ranks suitable options locally, and asks you to choose only when the leading
options are tied. The dashboard includes recorded decisions and execution metrics.
Gemini still analyzes the inspected page to propose actions; the local ranking applies
only after show candidates have been extracted.

The older local dashboard/browser-connector path is separate from the standalone
extension. The generated `dist/` package does not connect to `127.0.0.1` or the legacy
Gemini backend.

## Using a real site
Set `START_URL` and `ALLOWED_HOSTS` (e.g. `example.com`) in `.env`. Read the site's terms first.
Do not use it where automation is prohibited.

## Differences from the blueprint
- Flat folders instead of apps/ and packages/.
- Built-in `node:sqlite` instead of better-sqlite3.
- Actions target numbered elements rather than role/name.
- Booking requirements are extracted locally from common natural-language and labelled request formats.
- Not included: website-specific adapter, screenshot preview, task history screen, clear-data button
  (delete `data/` and `.taskpilot-browser-profile/`).

## Safety limits
Payment and secret-field blocking is keyword and field-type based, so it can miss unusual controls
(icon-only buttons, payment iframes). Watch the browser, especially on a new site.

## Gemini use, cost and privacy
Each agent step is a Gemini API call. `GEMINI_MODEL=gemini-3.5-flash-lite` is the default.
Your request, answers and visible page text
are sent to Gemini (only emails and long numbers are masked in page text), so avoid pages
showing personal details. Never share or commit `.env`.
