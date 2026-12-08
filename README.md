# TaskPilot (local prototype)

## Run on Windows
1. Install Node.js 24 LTS (22.13+ works).
2. Create a Google AI Gemini API key and enable Gemini API access.
3. Double-click `start.bat`. Set `GEMINI_API_KEY` in `.env` when Notepad opens.
   Open http://127.0.0.1:5173 (refresh if it opened early).
4. Try: `Book 2 Gold tickets for Sky Harbour at 7 PM today, under ₹800.`
   The bundled demo site should end in a handoff at "Proceed to pay".

Tests: `npm test`

Gemini retries transient overload/network failures up to six attempts with capped,
jittered backoff. If all attempts fail, the task pauses with a **Retry Gemini** button;
the browser session is preserved and the page is re-inspected before any next action.

## Connect an existing Chrome tab
1. Start TaskPilot with `npm run dev`.
2. In Chrome, open `chrome://extensions`, enable Developer mode, and choose **Load unpacked**.
3. Select the project's `browser-extension` folder, then reload the BookMyShow tab.
4. Open the TaskPilot extension, choose **Check tabs**, and select **Use this tab in TaskPilot**.
5. TaskPilot inspects that same tab. Review and approve the booking request before it acts.

The connector has host access only to BookMyShow and TaskPilot on
`127.0.0.1:5173`. It reuses an existing TaskPilot tab when available; it does not launch a
separate Chromium browser in the default `BROWSER_MODE=chrome-extension` mode. It does not
read cookies, browser storage, or field values. It sends a
small sanitized view of the visible page to Gemini. Payment/purchase controls and website
access restrictions remain blocked; CAPTCHA and Cloudflare challenges are never bypassed.
If the page is blocked, stop and follow the website's instructions instead of continuing
automation.

`BROWSER_MODE=playwright` explicitly enables the separate Playwright browser instead.
Keep the default `chrome-extension` setting to use your existing Chrome tabs.

At a readable seat map, TaskPilot asks for a preferred A-Z row and seat number(s) before selecting. If the
map is ambiguous, it asks you to select seats manually. Paid food/drink add-ons require
your confirmation of the displayed item and price. Pay/checkout/final-purchase controls
remain blocked; payment is always your step.

## Using a real site
Set `START_URL` and `ALLOWED_HOSTS` (e.g. `example.com`) in `.env`. Read the site's terms first.
Do not use it where automation is prohibited.

## Differences from the blueprint
- Flat folders instead of apps/ and packages/.
- Built-in `node:sqlite` instead of better-sqlite3.
- Actions target numbered elements rather than role/name.
- You confirm the request as written; there is no structured requirement extraction.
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
