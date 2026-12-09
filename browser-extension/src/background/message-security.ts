export interface ExtensionPageSender {
  id?: string;
  url?: string;
  tab?: unknown;
}

const allowedPages = new Set(["/popup.html", "/sidepanel.html", "/options.html"]);

export function isTrustedExtensionPage(sender: ExtensionPageSender, extensionId: string) {
  if (sender.id && sender.id !== extensionId) return false;
  if (!sender.url) return false;
  try {
    const url = new URL(sender.url);
    return url.protocol === "chrome-extension:" &&
      url.hostname === extensionId &&
      allowedPages.has(url.pathname);
  } catch {
    return false;
  }
}
