import type { EmbeddedPlaybackTarget } from "./embedded-player";
import { isRecord } from "./values.ts";

/*
 * What CNo's and PressPlayZ's embedded players say of themselves. None of them speaks Player.js,
 * and each has its own words for the same few things.
 */

export type EmbedMessage =
  | { type: "ready" | "play" | "pause" | "ended" | "error" }
  | { type: "time"; position: number; duration: number };

/** The players that say so in their own words; the others speak Player.js. */
const READERS: Record<string, (message: Record<string, unknown>) => EmbedMessage | null> = {
  cinesrc: (message) => {
    const event = typeof message.type === "string" && message.type.startsWith("cinesrc:") ? message.type.slice(8) : "";
    // An error is not the end: it goes on to another of its own servers.
    return event === "loadedmetadata" ? { type: "ready" } : common(event, message);
  },
  vidfast: (message) => {
    if (message.type !== "PLAYER_EVENT" || !isRecord(message.data)) return null;
    const { event, stage, fatal } = message.data;
    if (event === "ready") return stage === "media" ? { type: "ready" } : null;
    if (event === "error") return fatal === true ? { type: "error" } : null;
    return common(event, message.data);
  },
  vidmario: (message) => {
    // Before the video is there it says "play" with no length; an order to
    // start further on would be lost then.
    if (message.type !== "PLAYER_EVENT" || !isRecord(message.data) || !(Number(message.data.duration) > 0)) return null;
    return common(message.data.event, message.data);
  },
  ani: (message) => {
    if (message.ns !== "anipm.player") return null;
    if (message.event === "loaded" || message.event === "ready") return { type: "ready" };
    if (message.event === "error") return { type: "error" };
    return common(message.event, isRecord(message.data) ? message.data : {});
  },
};

function common(event: unknown, data: Record<string, unknown>): EmbedMessage | null {
  switch (event) {
    case "play":
    case "playing": return { type: "play" };
    case "pause": return { type: "pause" };
    case "ended": return { type: "ended" };
    case "timeupdate":
      return typeof data.currentTime === "number" && typeof data.duration === "number"
        ? { type: "time", position: data.currentTime, duration: data.duration }
        : null;
    default: return null;
  }
}

export const speaksItsOwnWords = (provider: string): boolean => provider in READERS;

export function readEmbedMessage(provider: string, data: unknown): EmbedMessage | null {
  return speaksItsOwnWords(provider) && isRecord(data) ? READERS[provider]!(data) : null;
}

/** The address to open, which is where most of these players take the place to start from. */
export function embedAddress(target: EmbeddedPlaybackTarget, startAt: number): string {
  if (!speaksItsOwnWords(target.provider)) return target.url;
  const url = new URL(target.url);
  const from = startAt >= 1 ? String(Math.floor(startAt)) : "";
  // The next episode is the app's to open: inside the frame it would be saved as this one.
  if (target.provider === "cinesrc") {
    url.searchParams.set("autonext", "false");
    if (from) {
      url.searchParams.set("t", from);
      url.searchParams.set("continueprompt", "false");
    }
  } else if (target.provider === "vidfast") {
    url.searchParams.delete("autoNext");
    url.searchParams.delete("nextButton");
    if (from) url.searchParams.set("startAt", from);
  } else if (target.provider === "vidmario") {
    url.searchParams.set("autonext", "false");
    url.searchParams.set("showNextEpisode", "false");
  } else if (from) {
    url.searchParams.set("start", from);
  }
  return url.toString();
}

/** What to send a player that takes the place to start from as an order, not in its address. */
export function startOrder(provider: string, startAt: number): Record<string, unknown> | null {
  return provider === "vidmario" ? { type: "SET_TIME", time: Math.floor(startAt) } : null;
}
