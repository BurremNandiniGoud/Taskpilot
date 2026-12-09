const APP_ORIGIN = "http://127.0.0.1:5173";

function isBookMyShowUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "bookmyshow.com" || url.hostname.endsWith(".bookmyshow.com"));
  } catch {
    return false;
  }
}

function replyFromTab(tabId, message, sendResponse) {
  chrome.tabs.sendMessage(tabId, message, response => {
    if (chrome.runtime.lastError) {
      sendResponse({ error: "Could not read the selected BookMyShow tab. Reload it and try again." });
      return;
    }
    sendResponse(response || { error: "The BookMyShow tab returned no response." });
  });
}

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  let senderOrigin = "";
  try {
    senderOrigin = new URL(sender.url).origin;
  } catch {
    sendResponse({ error: "Untrusted TaskPilot page." });
    return false;
  }
  if (senderOrigin !== APP_ORIGIN || !message || !Number.isInteger(message.tabId)) {
    sendResponse({ error: "Untrusted TaskPilot request." });
    return false;
  }

  chrome.tabs.get(message.tabId, tab => {
    if (chrome.runtime.lastError || !tab || !isBookMyShowUrl(tab.url)) {
      sendResponse({ error: "The selected tab is no longer an approved BookMyShow page." });
      return;
    }
    if (message.type === "OBSERVE_TAB") {
      replyFromTab(tab.id, { type: "OBSERVE" }, sendResponse);
      return;
    }
    if (message.type === "ACTIVATE_TAB") {
      chrome.windows.update(tab.windowId, { focused: true }, () => {
        if (chrome.runtime.lastError) {
          sendResponse({ error: "Could not focus the BookMyShow browser window." });
          return;
        }
        chrome.tabs.update(tab.id, { active: true }, () => {
          if (chrome.runtime.lastError) sendResponse({ error: "Could not switch to the BookMyShow tab." });
          else sendResponse({ ok: true });
        });
      });
      return;
    }
    if (message.type === "ACT_TAB") {
      replyFromTab(tab.id, { type: "ACT", action: message.action }, sendResponse);
      return;
    }
    sendResponse({ error: "Unsupported TaskPilot request." });
  });
  return true;
});
