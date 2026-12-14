import type { PageSnapshot } from "../shared/types.js";

export interface SnapshotDumpRegion {
  scope: "main" | "body";
  html: string;
}

export function redactFixtureText(value: string) {
  return value
    .replace(/\S+@\S+\.\w+/g, "[email]")
    .replace(/\b(?:otp|one[- ]time(?:\s+(?:password|code))?)\s*[:#-]?\s*\d{4,8}\b/gi, "[code]")
    .replace(/(\+91[\s-]?)?\b\d{10,19}\b/g, "[number]");
}

function sanitizedUrl(value: string) {
  try {
    const url = new URL(value);
    url.search = "";
    url.hash = "";
    return redactFixtureText(url.toString());
  } catch {
    return "[invalid-url]";
  }
}

export function sanitizeSnapshotForDump(snapshot: PageSnapshot): PageSnapshot {
  return {
    ...snapshot,
    url: sanitizedUrl(snapshot.url),
    title: redactFixtureText(snapshot.title),
    text: redactFixtureText(snapshot.text),
    headings: snapshot.headings?.map(redactFixtureText),
    controls: snapshot.controls.map(control => ({
      ...control,
      name: redactFixtureText(control.name),
      text: control.text ? redactFixtureText(control.text) : undefined,
      href: control.href ? sanitizedUrl(control.href) : undefined,
    })),
  };
}

export function captureSanitizedDom(): SnapshotDumpRegion {
  const redactText = (value: string) => value
    .replace(/\S+@\S+\.\w+/g, "[email]")
    .replace(/\b(?:otp|one[- ]time(?:\s+(?:password|code))?)\s*[:#-]?\s*\d{4,8}\b/gi, "[code]")
    .replace(/(\+91[\s-]?)?\b\d{10,19}\b/g, "[number]");
  const main = document.querySelector<HTMLElement>("main, [role=main]");
  const root = main || document.body;
  if (!root) throw new Error("The page has no DOM region to export.");

  const clone = root.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("script,style,noscript").forEach(element => element.remove());

  const sensitiveInputs = clone.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "input,textarea",
  );
  sensitiveInputs.forEach(element => {
    element.removeAttribute("value");
    element.removeAttribute("placeholder");
    if (element instanceof HTMLInputElement) element.value = "";
    else {
      element.value = "";
      element.textContent = "";
    }
  });

  const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT);
  let textNode = walker.nextNode();
  while (textNode) {
    textNode.nodeValue = redactText(textNode.nodeValue || "");
    textNode = walker.nextNode();
  }

  const elements = [clone, ...clone.querySelectorAll<HTMLElement>("*")];
  for (const element of elements) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on") ||
          /(password|passcode|otp|token|secret|authorization|cookie|session|api.?key|auth)/i.test(name) ||
          ["href", "xlink:href", "src", "srcset", "srcdoc", "action", "formaction", "value", "data", "poster", "background"].includes(name)) {
        element.removeAttribute(attribute.name);
      } else if (name === "style") {
        element.setAttribute(attribute.name, attribute.value.replace(/url\s*\([^)]*\)/gi, "url([redacted])"));
      } else {
        element.setAttribute(attribute.name, redactText(attribute.value));
      }
    }
  }

  return { scope: main ? "main" : "body", html: clone.outerHTML };
}
