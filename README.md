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
5. For AI assistance, open **Settings**, choose **Google Gemini** or **OpenAI**,
   enter that provider's API key, and save it. The extension stores the keys
   separately in trusted Chrome extension storage. You can prepare requests
   locally without a key. Visual seat maps require Gemini and screenshot consent.
6. Choose **Movie booking** or **Browser agent** in the popup or side panel.
   Starting a movie task from the popup
   or local dashboard opens **Movie booking** in the side panel. Review the
   booking details and approve before TaskPilot opens BookMyShow.

### Browser agent in your current window

After updating, reload TaskPilot at `chrome://extensions` and refresh the local
dashboard if you use it. Select **Browser agent** and enter “Open YouTube and
play Python tutorials”. Click **Open in new tab** on the dashboard or **Run**
in the extension. TaskPilot opens a new tab in the same window and shows
progress in the side panel. Allow optional YouTube access if prompted. If the
results open without playback, select **Allow YouTube and continue** in the
panel or choose a video yourself.

Explicit YouTube commands open a new tab. With YouTube already active, a
follow-up such as “Search for Python lists” reuses that tab. To reopen the
panel, select **Browser agent** and **Live panel** in the popup. These
commands work without an API key. The dashboard labels tasks that still use
the local Playwright browser **Run in separate browser**.

Run `node --test test/browser-panel.test.mjs` after building to check the
popup and dashboard with simulated YouTube results and playback.

### Movie booking and seat preferences

In **Movie booking**, enter a request such as “Book two Gold tickets for Idupu
Kayitham in Hyderabad tomorrow evening in Telugu 2D with center seats.”
TaskPilot collects missing details and
asks where you want to sit after the ticket count. You can also include a choice
in your request, such as “with center seats”, “in row G” or “seats G5 and G6”.
Review the seat position separately from the ticket category before approving.
For a late show, enter “9 PM to midnight”. TaskPilot also reads “9pm–12pm”
as 21:00 through 23:59 on the selected booking date. A standalone “12 PM”
still means noon. Check the full range in the review before approving.
The live panel stays beside BookMyShow. If you close it, use **Live panel**
in the popup to reopen it. If a popular city tile leaves the city picker open,
TaskPilot searches once for the exact city and checks the resulting location
before looking for the movie.

If the provider is busy or the connection drops, TaskPilot tries the same
extraction up to three times. If it still cannot read the response, it prepares
the request locally. A long provider cooldown skips the remaining attempts.
Check the original wording and the extracted details before approval. When a
previous extraction failed, the editor restores the saved instruction. Screenshot
consent is separate for each new task.

When you specify a cinema or area, TaskPilot checks the venue shown on the
listing and in the booking header. With a total budget, it checks the visible
category price times the ticket count before choosing seats. Check the final
fees and taxes on BookMyShow before paying.

TaskPilot searches for the full movie title and waits for suggestions. If the
full query returns no match, it can search by the first word while still
requiring the exact title. A **Filling Fast** tier qualifies for a seat search.
TaskPilot still has to verify adjacent seats in that tier.

TaskPilot confirms the ticket count in the theatre’s popup first. If your
category is missing or sold out, choose one of the available categories
shown in the panel and select **Submit answer**. The prices shown are per
ticket before fees. TaskPilot rechecks the category and your budget in the
same tab before opening the map.

With Gemini screenshot sharing enabled, choose **Approve and auto-select seats**
in the extension to authorize verified seat clicks for this booking. Use
**Continue and auto-select seats** to resume a paused booking. TaskPilot checks
the movie, language, date, showtime and ticket count before selecting seats,
then stops for review before checkout. The standard approval keeps the
visual seat preview for your review. The dashboard cannot authorize these
automatic clicks on your behalf.

| Choice | How TaskPilot selects seats |
| --- | --- |
| Best available | Favors adjacent seats near the horizontal center and middle rows of the visible seating area. |
| Center, Left, Right | Looks for the nearest available group to the center or chosen side of the map. |
| Front, Back | Uses a visible screen marker to tell which rows are closest or farthest. |
| Row G | Looks for a group in that row only. |
| G5, G6 | Requires one adjacent seat number per ticket in the same row. |

TaskPilot checks the dated booking header separately from alternative showtimes,
selects the requested quantity if needed, and clicks **Select Seats** once.
It checks clickable seats after each selection. For canvas maps, allowing Gemini
screenshot sharing for the task starts a seat search automatically. Otherwise,
open **Movie booking** in the side panel with BookMyShow active to give permission.
If the map is awaiting analysis, **Select best available seats** authorizes
TaskPilot to select the best verified group for the current ticket count,
category and position. **Preview seats first** lets you review the group
before clicking. Automatic selection requires high confidence and matching
green seat outlines. TaskPilot checks the spacing between seats for aisles
and verifies each click. If it cannot verify a match, it pauses for review.
It stops before checkout and payment.

If rows are cut off, scroll down in BookMyShow until the category heading,
row letters and seat numbers are visible together. Choose **Send new screenshot
to Gemini** to check the new view. The new preview replaces the previous one.
Only seats in the current view can be approved and clicked.

If an older booking saved a screening format such as 2D as its price category,
choose **Correct seat category and continue**. The extension checks the original
request for the category or asks you to choose one in the same tab.
If a seat click was not confirmed, choose **Recheck selected seats** with
the map visible. This checks for already selected seats without any clicks.
If the map is clear, choose **Select best available seats** for a fresh search.

Run `node --test test/seat-category-browser.test.mjs` after building to check
the unavailable Gold category, changed availability and a second screenshot
after scrolling. Run `node --test test/seat-popup-browser.test.mjs` to exercise a
resumed 6 PM booking with and without screenshot consent. Run
`node --test test/best-seats-browser.test.mjs` to test a dense seating map,
an unrelated invalid row and a seat that sells during selection. Run
`node --import tsx --test test/booking-browser.test.mjs` for the full simulated
booking with clickable seats.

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

The extension displays live task activity and can focus the BookMyShow tab.
It selects the earliest visible show within the requested time range.
It recognizes BookMyShow city route codes such as `hyd`, remembers the verified city
when later booking routes omit it, and pauses if a ticket, seat-map, or food route shows
a date different from the requested date. On the optional food-and-beverages page, it
asks you to review the show and seats and stops before checkout or payment.
It stops after seat selection and before checkout or payment, and does not bypass
CAPTCHA, queues, or access restrictions. The live BookMyShow showtime and seat-map
flow has not been end-to-end verified.

The extension also has a read-only observation path for the user-authorized active
HTTP(S) tab, using temporary `activeTab` access rather than broad site permissions.
Screenshot sharing is off by default and scoped to the task and provider.
For consented Gemini seat analysis, TaskPilot reads the visible seat-map layers
into a blank image. If the layers cannot be exported, the browser may require
a click on the TaskPilot toolbar icon to authorize a screenshot. Only the map
crop and booking context are sent to Gemini. The review image stays in memory.

## Voice input

Select **Dictate** in the extension or local dashboard and allow microphone
access. Wait for **Listening**, speak in English, then pause or select **Stop**.
TaskPilot uses English (India) and retries in English (US) if the browser
reports that the first locale is unsupported.

Try “Open Google Classroom” or “Open python dot org” in **Browser agent**. You can
also dictate movie requests and answers such as “two tickets” or “IMAX three D”.
The movie's language is a separate booking choice.

With YouTube active, try “Search for Butta Bomma song and play it” in the
side panel and select **Run**. From another site, say “Play Butta Bomma song
on YouTube”. Allow the optional YouTube permission if prompted. TaskPilot
checks the matching video and confirms that playback advances. If you decline,
you can still choose a video in the search results. A plain “Search for Butta
Bomma song” leaves the results open for you.

Review the text before submitting. Dictation inserts at the cursor or replaces
a selection. A ticket count or screening format replaces the whole answer.
**Discard** or Escape cancels dictation. If the speech service cuts out during
a prompt, **Use partial text** lets you keep the preview and finish typing.

The browser's speech service may process audio online. TaskPilot does not store
audio or send it to its server. If the extension cannot get permission, open
**Settings** and choose **Allow microphone access**. If speech recognition is
unavailable, type as usual or focus a text field and press **Win + H** on Windows.

Run `node --test test/voice-browser.test.mjs` after building to check the
extension and dashboard with simulated speech events in Playwright Chromium.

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
