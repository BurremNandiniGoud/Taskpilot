export function isSafeWebPageUrl(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username && !url.password;
  } catch {
    return false;
  }
}

export function safeObservationHref(value: string) {
  try {
    const url = new URL(value);
    if ((url.protocol !== "https:" && url.protocol !== "http:") ||
        url.username || url.password) return undefined;
    url.search = "";
    url.hash = "";
    return url.href.length <= 2048 ? url.href : undefined;
  } catch {
    return undefined;
  }
}
