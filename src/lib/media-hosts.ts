import catalog from "./provider-catalog.json" with { type: "json" };

/**
 * Media CDNs allowed to serve HLS playlists and segments, from each provider's
 * `mediaHosts`. The CSP's `connect-src` names the same ones; a test compares
 * them. A host that isn't listed fails closed.
 */
export const MEDIA_HOST_ALLOWLIST: readonly string[] = catalog.providers
  .flatMap((provider) => provider.mediaHosts as string[])
  .filter((host) => !host.startsWith("*."));

export function isAllowedMediaHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return MEDIA_HOST_ALLOWLIST.some(base => host === base || host.endsWith(`.${base}`));
}
