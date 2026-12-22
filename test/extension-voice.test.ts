import test from "node:test";
import assert from "node:assert/strict";
import { insertSpeech, spokenText } from "../browser-extension/src/ui/voice-text.js";
import { explicitFormat, explicitTicketCount, movieFormats, parseShowtimePreference } from "../browser-extension/src/shared/booking-preferences.js";
import { parseSeatPosition } from "../browser-extension/src/shared/seat-position.js";
import { DEFAULT_BOOKING_DEFAULTS } from "../browser-extension/src/shared/defaults.js";
import { launchTarget, requestedCourse } from "../web/launch.ts";
import { selectVideo, youtubeRequest } from "../browser-extension/src/shared/youtube.js";
import { tabCommand } from "../browser-extension/src/shared/browser-command.js";

test("dashboard and extension route explicit YouTube playback to a browser tab", () => {
  assert.deepEqual(tabCommand("Open youtube and play python tutorials"), {
    url: "https://www.youtube.com/results?search_query=python%20tutorials",
    youtube: {query:"python tutorials", play:true, explicit:true},
  });
  assert.equal(tabCommand("Play python tutorials"), undefined);
  assert.equal(tabCommand("Open YouTube")?.url, "https://www.youtube.com/");
  assert.equal(tabCommand("Search Google for C++ basics")?.url, "https://www.google.com/search?q=C%2B%2B%20basics");
  assert.equal(tabCommand("Open https://example.org/"), undefined);
  assert.equal(tabCommand("Search MDN for Array and open the closest result"), undefined);
  const follow = tabCommand("Search YouTube for Python tutorials and open the closest result");
  assert.deepEqual(follow?.youtube, {query:"Python tutorials",play:false,explicit:true,selection:"closest"});
  const links = [
    {label:"Something else",url:"/watch?v=11111111111"},
    {label:"Python Tutorial for Beginners",url:"/watch?v=22222222222"},
  ];
  assert.equal(selectVideo(links,"python tutorials")?.id,"22222222222");
  assert.equal(selectVideo(links,"python tutorials","first")?.id,"11111111111");
});

test("the side panel understands a YouTube search followed by explicit playback", () => {
  const spoken = spokenText("Search for buttabomma song and play it.", "command")!;
  assert.deepEqual(youtubeRequest(spoken, "www.youtube.com"), {
    query: "buttabomma song", play: true, explicit: false,
  });
  assert.equal(youtubeRequest(spoken, "notyoutube.com"), undefined);
  assert.equal(youtubeRequest("Search for Butta Bomma song", "www.youtube.com")?.play, false);
  assert.equal(youtubeRequest("Search YouTube for play it again", "example.org")?.play, false);
  assert.equal(youtubeRequest("Search Google for Butta Bomma", "www.youtube.com"), undefined);
  for (const command of [
    "Search YouTube for Butta Bomma song, and play it!",
    "Open YouTube and play \"Butta Bomma\" song",
    "Please play Butta Bomma song on YouTube.",
    "Search for Butta Bomma song on YouTube and play it",
  ]) {
    assert.deepEqual(youtubeRequest(command, "example.org"), { query: "Butta Bomma song", play: true, explicit: true });
  }
});

test("YouTube matching handles joined titles without selecting a random song, mix or playlist", () => {
  const query = "buttabomma song";
  const skipped = [
    { label: "Random movie song", url: "/watch?v=11111111111" },
    { label: "Butta Bomma song reaction", url: "/watch?v=22222222222" },
    { label: "Butta Bomma full movie", url: "/watch?v=33333333333" },
    { label: "Mix - Butta Bomma song", url: "/watch?v=44444444444&list=RD44444444444" },
    { label: "Butta Bomma song", url: "/watch?v=55555555555&list=PL2" },
    { label: "Butta Bomma song", url: "https://example.org/watch?v=66666666666" },
    { label: "Butta Bomma song", url: "/shorts/77777777777" },
  ];
  assert.equal(selectVideo(skipped, query), undefined);
  const match = { label: "Butta Bomma Full Video Song", url: "/watch?v=01234567890&list=RD01234567890" };
  assert.equal(selectVideo([...skipped, match], query)?.id, "01234567890");
  assert.equal(selectVideo([{ ...match, label: "#ButtaBomma Song" }], "Butta Bomma song")?.id, "01234567890");
});

test("English commands reach the existing launcher and Classroom parsers", () => {
  const command = (words: string) => spokenText(words, "command")!;
  assert.equal(launchTarget(command("  Open   python dot org. "))?.url, "https://python.org/");
  assert.equal(launchTarget(command("Open G mail!"))?.name, "Gmail");
  assert.equal(requestedCourse(command("Open my C. N. class.")), "CN");
  assert.equal(command("Search You Tube for dot com companies?"), "Search YouTube for dot com companies");
  assert.equal(command("Open https://example.org/Path?a=2"), "Open https://example.org/Path?a=2");
  assert.equal(command("Open Google Classroom..."), "Open Google Classroom");
});

test("spoken booking details remain distinct and match available options", () => {
  const prompt = spokenText("Book two Gold tickets in I max three D at seven P M.", "booking")!;
  assert.equal(explicitTicketCount(prompt), 2);
  assert.equal(explicitFormat(prompt), "IMAX 3D");
  assert.equal(parseShowtimePreference(prompt, DEFAULT_BOOKING_DEFAULTS.timeOfDayRanges)?.start, "19:00");
  assert.equal(spokenText("six to nine p.m.", "timeRange"), "6 to 9 p.m");
  for (const format of movieFormats) assert.equal(spokenText(format, "format"), format);
  assert.equal(spokenText("two D", "format"), "2D");
  assert.equal(spokenText("Four D X three-D.", "format"), "4DX 3D");
  assert.equal(spokenText("Screen X.", "format"), "SCREENX");
  assert.equal(spokenText("2D or 3D", "format"), undefined);
  assert.equal(spokenText("Two tickets, please.", "ticketCount"), "2");
  assert.equal(spokenText("I need four tickets.", "ticketCount"), "4");
  assert.equal(spokenText("ten", "ticketCount"), "10");
  for (const invalid of ["2D", "three D", "eleven", "0", "two or three", "22 tickets"]) {
    assert.equal(spokenText(invalid, "ticketCount"), undefined);
  }
  assert.equal(spokenText("silver seats", "seatCategory"), "Silver");
  assert.equal(parseSeatPosition(spokenText("G five and G 6.", "seatPosition")!, 2), "G5, G6");
  assert.equal(spokenText("January 12th, 2027", "date"), "12th January 2027");
  assert.equal(spokenText("Tomorrow.", "date"), "Tomorrow");
  assert.equal(spokenText("Three D.", "movie"), "Three D");
  assert.equal(spokenText("Telugu.", "language"), "Telugu");
});

test("cursor insertion and selection replacement preserve surrounding text and punctuation", () => {
  assert.deepEqual(insertSpeech("Open class", 5, 5, "CN"), { value: "Open CN class", caret: 7 });
  assert.deepEqual(insertSpeech("Search (Java).", 8, 12, "Python"), { value: "Search (Python).", caret: 14 });
  assert.deepEqual(insertSpeech("Open", 4, 4, "Gmail"), { value: "Open Gmail", caret: 10 });
  assert.deepEqual(insertSpeech("today", 0, 5, "tomorrow"), { value: "tomorrow", caret: 8 });
});
