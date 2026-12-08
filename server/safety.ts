const PAY = /\b(pay|payment|pay ?now|make ?payment|paytm|upi|net ?banking|place order|confirm (and )?(buy|pay|purchase|booking)|complete booking|purchase|buy now|check ?out)\b/i;
const SECRET = /password|passcode|\botp\b|one.?time|cvv|cvc|card (number|details)?|\bupi\b(?!\s*(available|ide))|\bpin\b|cc-|banking password/i;
const BLOCKED = /(captcha|i.?m not a robot|robot verification|attention required|why have i been blocked|what can i do to resolve this|cloudflare|virtual queue|you.?re in a queue|too many requests|rate limit|temporarily unavailable|access denied|bot detected|automated traffic|blocked by robot)/i;
export const isPayment = (text: string) => PAY.test(text);
export const isSecret = (text: string) => SECRET.test(text);
export const isAccessBlocked = (text: string) => BLOCKED.test(text);
export const isPaymentUrl = (url: string) => /pay|checkout|billing/i.test(new URL(url).pathname);
export function isAllowedUrl(url: string, hosts: string[]) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && hosts.some(h => u.hostname === h || u.hostname.endsWith("." + h));
  } catch { return false; }
}
export const redact = (s: string) =>
  s.replace(/\S+@\S+\.\w+/g, "[email]").replace(/(\+91[\s-]?)?\b\d{10,19}\b/g, "[number]");
