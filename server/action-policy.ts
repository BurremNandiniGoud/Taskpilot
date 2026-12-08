import { isAllowedUrl, isPayment, isPaymentUrl, isSecret, isAccessBlocked } from "./safety.ts";

type Element = { id: number; name: string; href?: string };
type Page = { url: string; title: string; text: string; elements: Element[] };
type Action =
  | { kind: "navigate"; url: string }
  | { kind: "click"; id: number }
  | { kind: "fill" | "select"; id: number; value: string }
  | { kind: "scroll"; direction: "up" | "down" | "left" | "right"; amount: number }
  | { kind: "wait" };

export function validateBrowserAction(action: Action, page: Page, hosts: string[]) {
  if (!isAllowedUrl(page.url, hosts)) throw new Error("The current page is not on an approved host.");
  if (isAccessBlocked(`${page.title}\n${page.text}`)) throw new Error("An access restriction is active. Automated actions are stopped.");
  if (isPaymentUrl(page.url)) throw new Error("Payment pages require manual handling.");
  if (action.kind === "navigate") {
    if (!isAllowedUrl(action.url, hosts)) throw new Error("Navigation to an unapproved host was blocked.");
    return;
  }
  if (action.kind === "scroll") return;
  if (action.kind === "wait") return;
  const element = page.elements.find(item => item.id === action.id);
  if (!element) throw new Error("The requested control was not present in the latest page inspection.");
  const details = `${element.name} ${element.href || ""}`;
  if (isSecret(details)) throw new Error("A sensitive field needs manual handling.");
  if (action.kind === "click" && isPayment(details)) throw new Error("Payment and purchase controls are blocked.");
  if (element.href && !isAllowedUrl(element.href, hosts)) throw new Error("A link to an unapproved host was blocked.");
}
