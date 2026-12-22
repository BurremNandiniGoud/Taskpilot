import { commonCategories, explicitTicketCount, movieFormats } from "../shared/booking-preferences";
import type { RequirementField } from "../shared/types";

export type VoiceField = RequirementField | "command" | "booking";

function commandText(text: string) {
  // Only join spoken domains in a navigation command, never in a search query.
  return text
    .replace(/^((?:open|visit|go to|launch) )([a-z0-9-]+(?: dot [a-z0-9-]+)+)$/i,
      (_, action, domain) => action + domain.replace(/ dot /gi, "."))
    .replace(/\b((?:[a-z][. ]+){1,4}[a-z])\.? (?=class(?:room)?\b|course\b)/gi,
      letters => letters.replace(/[. ]/g, "").toUpperCase() + " ")
    .replace(/^((?:open|visit|go to|launch) )g mail$/i, "$1Gmail")
    .replace(/^((?:open|visit|go to|launch|search) )you tube\b/i, "$1YouTube");
}

function screeningText(text: string) {
  return text.replace(/\bi max\b/gi, "IMAX")
    .replace(/\b(?:four|4)[ -]?d[ -]?x\b/gi, "4DX")
    .replace(/\b(two|three|2|3)[ -]?d\b/gi, (_, number) => /^(two|2)$/i.test(number) ? "2D" : "3D");
}

function timeText(text: string) {
  const hours = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  return text.replace(/\b([ap])\.? m\b/gi, "$1m")
    .replace(/\b[a-z]+(?=\s*(?:[ap]\.?m\b|(?:to|and) (?:\w+) ?[ap]\.?m\b))/gi, word => {
      const index = hours.indexOf(word.toLowerCase());
      return index === -1 ? word : String(index + 1);
    });
}

export function spokenText(transcript: string, field: VoiceField) {
  // Automatic sentence punctuation can break exact command and option matching.
  const words = transcript.trim().replace(/[.?!,]+$/, "").trim().replace(/\s+/g, " ");
  if (field === "command") return commandText(words);
  if (field === "booking") return timeText(screeningText(words));
  if (field === "movie" || field === "city" || field === "language") return words;

  const answer = words.replace(/,? please$/i, "");
  switch (field) {
    case "ticketCount": {
      const count = answer.match(/^(?:i (?:need|want|would like) )?(\w+)(?: (?:tickets?|seats?))?$/i)?.[1];
      if (count) return explicitTicketCount(count + " tickets")?.toString();
      return;
    }
    case "format": {
      const format = screeningText(answer).toUpperCase().replace(/^EPIC$/, "EPIQ").replace(/[ .-]/g, "");
      return movieFormats.find(option => option.replaceAll(" ", "") === format);
    }
    case "seatCategory":
      return commonCategories.find(category => answer.toLowerCase().replace(/ seats?$/, "") === category.toLowerCase()) ?? answer;
    case "seatPosition":
      return answer.replace(/\b([a-z]{1,3}) (\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi,
        (_, row, number) => row.toUpperCase() + (explicitTicketCount(number + " tickets") ?? number));
    case "timeRange":
      return timeText(answer);
    case "date":
      return answer.replace(/^([a-z]+) (\d{1,2}(?:st|nd|rd|th)?)(?:,? (\d{4}))?$/i,
        (_, month, day, year) => [day, month, year].filter(Boolean).join(" "));
  }
}

export function insertSpeech(original: string, start: number, end: number, words: string) {
  const before = original.slice(0, start);
  const after = original.slice(end);
  const prefix = before + (/[^\s([{]$/.test(before) ? " " : "") + words;
  const value = prefix + (/^[^\s.,!?:;)\]}]/.test(after) ? " " : "") + after;
  return { value, caret: prefix.length };
}
