const results = document.querySelector("#results");
const scan = document.querySelector("#scan");

function isBookMyShowUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "bookmyshow.com" || url.hostname.endsWith(".bookmyshow.com"));
  } catch {
    return false;
  }
}

function observeTab(tabId) {
  return new Promise(resolve => {
    chrome.tabs.sendMessage(tabId, { type: "OBSERVE" }, response => {
      if (chrome.runtime.lastError) {
        resolve({ error: "Reload this BookMyShow tab to enable the connector." });
        return;
      }
      resolve(response || { error: "The page did not respond." });
    });
  });
}

scan.addEventListener("click", async () => {
  scan.disabled = true;
  results.textContent = "Checking open tabs…";
  const tabs = await chrome.tabs.query({});
  const matches = tabs.filter(tab => tab.id !== undefined && isBookMyShowUrl(tab.url || ""));
  if (!matches.length) {
    results.textContent = "No open BookMyShow tab found.";
    scan.disabled = false;
    return;
  }
  results.replaceChildren();
  for (const tab of matches) {
    const snapshot = await observeTab(tab.id);
    const item = document.createElement("section");
    item.className = "tab";
    const title = document.createElement("strong");
    title.textContent = snapshot.title || tab.title || "BookMyShow";
    item.append(title);
    const url = document.createElement("small");
    url.textContent = snapshot.url || tab.url;
    item.append(url);
    const state = document.createElement("p");
    state.className = snapshot.blocked || snapshot.error ? "warning" : "";
    state.textContent = snapshot.error || (snapshot.blocked
      ? "Access block detected. TaskPilot will not bypass it."
      : "BookMyShow tab found. Continue in TaskPilot to inspect and resume.");
    item.append(state);
    const useTab = document.createElement("button");
    useTab.textContent = "Use this tab in TaskPilot";
    useTab.addEventListener("click", () => {
      const target = new URL("http://127.0.0.1:5173/");
      target.searchParams.set("extensionId", chrome.runtime.id);
      target.searchParams.set("tabId", String(tab.id));
      chrome.tabs.query({ url: "http://127.0.0.1:5173/*" }, appTabs => {
        const existing = appTabs.find(item => item.id !== undefined);
        if (existing?.id !== undefined) {
          chrome.tabs.update(existing.id, { url: target.href, active: true });
        } else {
          chrome.tabs.create({ url: target.href });
        }
        window.close();
      });
    });
    item.append(useTab);
    results.append(item);
  }
  scan.disabled = false;
});
