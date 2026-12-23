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

/**
 * The players that offer to be controlled from the page around them, without
 * controls of their own. Not vidfast.vc, which obeys only sites it knows, nor
 * ani.pm, whose rules ask that nothing covers its player.
 */
export function takesAppControls(target: EmbeddedPlaybackTarget): boolean {
  return (target.provider === "youtube" || target.provider === "cinesrc") && isAllowedEmbeddedPlayerTarget(target);
}
