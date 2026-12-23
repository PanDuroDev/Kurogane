import { isAllowedEmbeddedPlayerTarget, type EmbeddedPlaybackTarget } from "./embedded-player";
import { getPreference, setPreference } from "./preferences";

/*
 * The app's controls over another site's player, instead of that player's own:
 * something to turn on. The stored name is from when it was YouTube's alone.
 */
export function readAppControlsPreference(): boolean {
  return getPreference("youtubeAppControls");
}

export function writeAppControlsPreference(enabled: boolean): void {
  setPreference("youtubeAppControls", enabled);
}

/** File hosts whose player didn't answer since the app opened: they are not asked again. */
const silent = new Set<string>();

export function keepsOwnControls(address: string): void {
  silent.add(new URL(address).hostname);
}

/**
 * The players that offer to be controlled from the page around them. Which file
 * hosts do is known only by asking each (lib/player-js-media.ts). Not
 * vidfast.vc, which obeys only sites it knows, nor ani.pm, whose rules ask that
 * nothing covers its player.
 */
export function takesAppControls(target: EmbeddedPlaybackTarget): boolean {
  if (!isAllowedEmbeddedPlayerTarget(target)) return false;
  return target.provider === "youtube" || target.provider === "cinesrc"
    || target.provider === "filehost" && !silent.has(new URL(target.url).hostname);
}
