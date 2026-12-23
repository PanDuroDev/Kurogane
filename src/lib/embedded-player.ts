import type { PlaybackTarget, Source } from "./api";
import catalog from "./provider-catalog.json" with { type: "json" };

/** The players a frame may open, by group: `embeds` in the catalogue, which Rust and the CSP follow too. */
export const EMBEDDED_PLAYER_HOSTS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(catalog.embeds).map(([group, { hosts }]) => [group, hosts]),
);

export type EmbeddedPlaybackTarget = Extract<PlaybackTarget, { type: "embed" }>;

export function isAllowedEmbeddedPlayerTarget(target: EmbeddedPlaybackTarget): boolean {
  const hosts = EMBEDDED_PLAYER_HOSTS[target.provider];
  if (!hosts || typeof target.url !== "string") return false;

  try {
    const url = new URL(target.url);
    const hostname = url.hostname.toLowerCase();
    return (
      url.protocol === "https:" &&
      hosts.includes(hostname) &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash
    );
  } catch {
    return false;
  }
}

/**
 * Older/native direct-source responses are treated as direct media. An embed
 * is accepted only when the target and legacy src alias agree and its exact
 * provider host is on the frontend allowlist.
 */
export function resolvePlaybackTarget(source: Source): PlaybackTarget | null {
  const target = source.target;
  if (!target) {
    return source.src ? { type: "direct", url: source.src } : null;
  }

  if (target.url !== source.src) return null;
  if (target.type === "direct") return target;
  return isAllowedEmbeddedPlayerTarget(target) ? target : null;
}
