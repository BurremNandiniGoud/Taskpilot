export interface ExtensionPageSender {
  id?: string;
  url?: string;
  tab?: unknown;
}

export const LOCAL_WEB_APP_ORIGIN = "http://127.0.0.1:5173";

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

export function isTrustedWebAppSender(sender: ExtensionPageSender, extensionId: string) {
  if (sender.id && sender.id !== extensionId) return false;
  if (!sender.url) return false;
  try {
    return new URL(sender.url).origin === LOCAL_WEB_APP_ORIGIN;
  } catch {
    return false;
  }
}
