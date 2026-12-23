import type { EmbeddedPlaybackTarget } from "./embedded-player";
import { isRecord } from "./values.ts";

/*
 * What CNo's embedded players say of themselves. None of them speaks Player.js,
 * and each has its own words for the same few things.
 */

export type EmbedMessage =
  | { type: "ready" | "play" | "pause" | "ended" | "error" }
  /** It went to another episode by itself: the one after this, or one picked from its list. */
  | { type: "next" | "elsewhere" }
  /** Its full screen button, when that is left to the app. */
  | { type: "fullscreen" }
  /** 0 to 100, as Player.js has it. */
  | { type: "volume"; level: number }
  | { type: "time"; position: number; duration: number };

/** The players that say so in their own words; the others speak Player.js. */
const READERS: Record<string, (message: Record<string, unknown>) => EmbedMessage | null> = {
  cinesrc: (message) => {
    const event = typeof message.type === "string" && message.type.startsWith("cinesrc:") ? message.type.slice(8) : "";
    if (event === "nextepisode") return { type: message.source === "episode-selector" ? "elsewhere" : "next" };
    if (event === "response") {
      return message.command === "getVolume" && typeof message.result === "number" && message.result >= 0 && message.result <= 1
        ? { type: "volume", level: Math.round(message.result * 100) }
        : null;
    }
    // An error is not the end: it goes on to another of its own servers.
    return event === "loadedmetadata" ? { type: "ready" } : common(event, message);
  },
  vidfast: (message) => {
    if (message.type === "vidfast:fullscreen-click") return { type: "fullscreen" };
    if (message.type !== "PLAYER_EVENT" || !isRecord(message.data)) return null;
    const { event, stage, fatal } = message.data;
    if (event === "ready") return stage === "media" ? { type: "ready" } : null;
    if (event === "error") return fatal === true ? { type: "error" } : null;
    return common(event, message.data);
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

/** Asks its volume, or sets it (0 to 100). Null for a player that does not take that from the app. */
export function volumeCommand(provider: string, level?: number): Record<string, unknown> | null {
  if (provider !== "cinesrc") return null;
  return level === undefined
    ? { type: "cinesrc:command", command: "getVolume", args: [] }
    : { type: "cinesrc:command", command: "setVolume", args: [level / 100] };
}

/** Tells a player that left full screen to the app how that stands, for its button. */
export function fullscreenState(provider: string, fullscreen: boolean): Record<string, unknown> | null {
  return provider === "vidfast" ? { type: "vidfast:fullscreen-state", fullscreen } : null;
}

/**
 * VidFast takes commands only from websites it has verified, but anyone may
 * dress it (https://docs.vidfast.vc/parameters). So it looks like the app's
 * player, and its Cast button leaves the corner where the app's settings are.
 */
const VIDFAST_LOOK: Record<string, string> = {
  theme: "ffffff",
  font: "system-ui",
  chromecastPosition: "top-left",
  fullscreenBehavior: "external",
  vars: JSON.stringify({
    "menu-background": "rgba(30,30,32,.92)",
    "menu-radius": "12px",
    "button-radius": "50%",
    "progress-height": "4px",
  }),
  css: ".vf-button svg{transform:scale(.72)}.vf-progress .MuiSlider-thumb{width:12px;height:12px}",
};

/** The address to open, which is where these players take the place to start from. */
export function embedAddress(target: EmbeddedPlaybackTarget, startAt: number): string {
  if (!speaksItsOwnWords(target.provider)) return target.url;
  const url = new URL(target.url);
  const from = startAt >= 1 ? String(Math.floor(startAt)) : "";
  // The next episode is the app's to open: inside the frame it would be saved as this one.
  if (target.provider === "cinesrc") {
    url.searchParams.set("autonext", "false");
    url.searchParams.set("color", "#ffffff");
    if (from) {
      url.searchParams.set("t", from);
      url.searchParams.set("continueprompt", "false");
    }
  } else if (target.provider === "vidfast") {
    // Both are on unless told otherwise.
    url.searchParams.set("autoNext", "false");
    url.searchParams.set("nextButton", "false");
    for (const [name, value] of Object.entries(VIDFAST_LOOK)) url.searchParams.set(name, value);
    if (from) url.searchParams.set("startAt", from);
  } else if (from) {
    url.searchParams.set("start", from);
  }
  return url.toString();
}
