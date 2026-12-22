import type { Page } from "playwright";
import { contentUrl } from "./results.ts";

export async function verifyPlayback(page: Page, expected: string, signal: AbortSignal) {
  let start: number | undefined;
  let clicked = false;
  for (let i = 0; i < 60; i++) {
    signal.throwIfAborted();
    const state = await page.evaluate(() => {
      const player = document.querySelector("#movie_player");
      const video = player?.querySelector<HTMLVideoElement>("video.html5-main-video");
      return {
        url: location.href,
        ad: !!player?.matches(".ad-showing,.ad-interrupting"),
        ready: !!video && !video.ended && !video.seeking && video.readyState >= 2,
        paused: video?.paused,
        time: video?.currentTime ?? 0,
        error: !!video?.error || !!document.querySelector(".ytp-error-content-wrap")?.getClientRects().length
      };
    });
    if (contentUrl(state.url,"youtube") !== expected)
      throw new Error("YouTube switched videos before playback was verified.");
    if (!state.ad && state.error) throw new Error("YouTube could not play this video in the isolated browser.");
    if (state.ready && !state.ad && !state.paused) {
      start ??= state.time;
      if (state.time - start >= 1 && contentUrl(page.url(),"youtube") === expected) return;
    } else {
      start = undefined;
      if (!clicked && !state.ad && state.paused && i >= 3) {
        const play = page.locator('#movie_player:not(.ad-showing):not(.ad-interrupting) button.ytp-play-button[aria-label^="Play"]:visible');
        if (await play.count() === 1 && contentUrl(page.url(),"youtube") === expected) {
          signal.throwIfAborted();
          await play.click({timeout:2000});
          clicked = true;
        }
      }
    }
    await page.waitForTimeout(500);
  }
  throw new Error("YouTube opened but playback of the selected video could not be confirmed.");
}
