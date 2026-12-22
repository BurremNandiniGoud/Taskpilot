import { normalizeExplicitPreferences, explicitTicketCount } from "./booking-preferences.js";
import { localDate } from "./bookmyshow-route.js";
import { requestedCity } from "./cities.js";
import { bookingMovieTitle } from "./movie-matching.js";
import { parseSeatPosition } from "./seat-position.js";
import type { BookingDefaults, BookingRequest } from "./types.js";

const languages = /\b(Telugu|Hindi|Tamil|English|Kannada|Malayalam|Marathi|Punjabi|Gujarati|Bengali|Odia|Urdu|Assamese|Korean|Japanese)\b/gi;
const cities = /\b(Hyderabad|Hyd|Sangareddy|Sangareddi|Mahbubnagar|Mahabubnagar|Secunderabad|Vijayawada|Warangal|Visakhapatnam|Vizag|Mumbai|Delhi-NCR|New Delhi|Delhi|Bengaluru|Bangalore|Chennai|Pune|Kolkata|Chandigarh|Ahmedabad|Kochi)\b/gi;
const dates = /\b(day\s+after\s+tomorrow|tomorrow|today|\d{4}-\d\d-\d\d|\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:,?\s+\d{4})?)\b/gi;

function distinct(text: string, pattern: RegExp) {
  const found = new Map<string, string>();
  for (const match of text.matchAll(pattern)) found.set(match[0].toLowerCase(), match[0]);
  return [...found.values()];
}

function movieName(prompt: string, modelTitle?: string | null) {
  const quoted = [...prompt.matchAll(/(?:^|\s)["“']([^"”'\n]{1,120})["”'](?=\s|[,;.!?]|$)/g)];
  if (quoted.length) return quoted.length === 1 ? quoted[0][1].trim() : null;
  // Keep titles with prepositions intact if they occur verbatim in the request.
  if (modelTitle) {
    const index = prompt.toLowerCase().indexOf(modelTitle.toLowerCase());
    if (index >= 0) return prompt.slice(index, index + modelTitle.length);
  }
  const prefix = prompt.match(/\b(?:tickets?|seats?)\s+(?:for|to see|of)\s+(?:(?:the )?(?:movie|film)\s+)?|\b(?:watch|see|movie called|film called)\s+/i)
    || prompt.match(/^(?:please )?(?:book|find|show me)\s+(?:me\s+)?/i);
  if (!prefix && !/^[^,;\n]{1,120}\s+(?:movie|tickets?)\b/i.test(prompt)) return null;
  const tail = prefix ? prompt.slice(prefix.index! + prefix[0].length) : prompt;
  let name = tail.split(/[,;!?\n]|\s+(?:tickets?|seats?|in|at|near|on|for|with|under|below|between|from|today|tomorrow|day after tomorrow|morning|afternoon|evening|night|[23]d|\d{4}-\d\d-\d\d)\b/i)[0]
    .replace(/\.$/, "").replace(/\s+(?:movie|film)$/i, "").trim();
  const language = distinct(name, languages)[0];
  if (language && name.endsWith(language)) name = name.slice(0, -language.length).trim();
  if (!name || name.length > 120 || /^(?:a|an|the|any|some|movie|film|tickets?|seats?)$/i.test(name) ||
      /^(?:a movie|any|some|today|tomorrow|in|at|on|[1-9]|10|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(name) ||
      /\b(?:or|tickets?|seats?|[23]d|please|book|find)\b/i.test(name)) return null;
  return name;
}

// Recover explicit details even when the provider is offline. Unresolved fields
// go through the same questions and approval as provider-prepared requests.
export function prepareBookingRequest(prompt: string, defaults: BookingDefaults, model?: BookingRequest): BookingRequest {
  const labels = new Map<string, string>();
  for (const match of prompt.matchAll(/(?:^|[,;\n])\s*(movie|film|city|language|location|area|cinema|theatre|tickets?|seat category|seat position|budget|maximum total)\s*:\s*([^,;\n]+)/gi)) {
    labels.set(match[1].toLowerCase(), match[2].trim());
  }
  function field(name: string, max = 120) {
    const value = labels.get(name);
    return value && value.length <= max ? value : null;
  }
  const title = field("movie") || field("film") || movieName(prompt, model?.movie);
  // Do not turn words in a movie title into a date, city, language or price tier.
  const text = title ? prompt.replace(title, " ") : prompt;
  const places = distinct(text, cities);
  const spoken = distinct(text, languages);
  const days = distinct(text, dates);
  const tiers = distinct(text, /\b(gold|silver|sofa|platinum|recliner|balcony|premium|loungers?)\b/gi);
  const budget = text.match(/\b(?:under|below|up to|budget|max(?:imum)?(?: total)?)\s*(?:of\s*|:\s*)?(?:₹|rs\.?|inr)?\s*(\d{1,8}(?:,\d{3}){0,2}(?:\.\d{1,2})?)\b(?![.,]\d|\s*(?:each|per|a ticket))/i);
  const venue = text.match(/\bat\s+([^\d,;\n]{1,65}?\b(?:cinemas?|theatres?|theaters?|multiplex)(?:\s*:\s*[\p{L} -]+?)?)(?=\s+(?:in|at|on|for|today|tomorrow|with|from|between|under|\d)\b|[,;.!?\n]|$)/iu);
  const area = text.match(/\bnear\s+([\p{L} -]{2,60}?)(?=\s+(?:in|at|on|today|tomorrow|with|for|\d)\b|[,;.!?\n]|$)/iu);
  const count = field("tickets") || field("ticket");
  const date = days.length === 1 ? days[0] : days.length ? null : model?.date;
  const request = normalizeExplicitPreferences({
    movie: title ? bookingMovieTitle(title) : null,
    city: field("city", 80) || requestedCity(text, places.length === 1 ? places[0] : model?.city || null),
    language: spoken.length > 1 ? null : field("language", 80) || spoken[0] || model?.language || null,
    date: date ? localDate(date, defaults.timezone) || null : null,
    location: field("location") || field("area") || model?.location || area?.[1] || null,
    cinema: field("cinema") || field("theatre") || venue?.[1] || model?.cinema || null,
    ticketCount: count ? explicitTicketCount(count + " tickets") || null : model?.ticketCount || null,
    seatCategory: field("seat category", 40) || tiers[0] || model?.seatCategory || null,
    timeRange: null,
    maxTotal: Number(budget?.[1].replaceAll(",", "")) || model?.maxTotal || null,
  }, text, defaults.timeOfDayRanges);
  if (places.length > 1 && !/\bfrom\s+.+?\s+to\b/i.test(text) && !field("city")) request.city = null;
  if (tiers.length > 1 || /\b(?:not|avoid|except|no)\s+(?:the\s+)?(?:platinum|recliner|balcony|premium|loungers?)\b/i.test(text)) request.seatCategory = null;
  const position = field("seat position");
  if (position) request.seatPosition = parseSeatPosition(position, request.ticketCount || 0) || null;
  return request;
}
