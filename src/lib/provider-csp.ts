/**
 * What the webview's security policy (src-tauri/tauri.conf.json) has to allow
 * for the providers: `frame-src` for the players in `embeds`, and
 * `connect-src` for the streams in `mediaHosts`. The app itself doesn't use
 * this; `npm run providers:csp` writes the policy with it, and a test checks
 * the written one.
 */
export type ProviderCatalog = {
  providers: readonly { id: string; mediaHosts: readonly string[] }[];
  /** `providers`: only these providers' own code hands out these players. */
  embeds: Readonly<Record<string, { providers?: readonly string[]; hosts: readonly string[] }>>;
};

export type CspPolicy = Readonly<Record<string, string>>;

/** What the app connects to for itself. `ws:` is Vite's, in development. */
const APP_CONNECTIONS: ReadonlySet<string> = new Set([
  "'self'", "ipc:", "http://ipc.localhost", "ws:", "https://api.github.com",
]);

const listed = (policy: CspPolicy, directive: string) => (policy[directive] ?? "").split(/\s+/).filter(Boolean);

/** The policy with exactly the providers' hosts. Hosts already there keep their places. */
export function withProviderHosts(catalog: ProviderCatalog, policy: CspPolicy): CspPolicy {
  const update = (directive: string, hosts: readonly string[], own: ReadonlySet<string>) => {
    const wanted = new Set(hosts.map((host) => `https://${host}`));
    const kept = listed(policy, directive).filter((source) => own.has(source) || wanted.has(source));
    return [...new Set([...kept, ...wanted])].join(" ");
  };
  return {
    ...policy,
    "frame-src": update("frame-src", Object.values(catalog.embeds).flatMap(({ hosts }) => hosts), new Set()),
    "connect-src": update("connect-src", catalog.providers.flatMap(({ mediaHosts }) => mediaHosts), APP_CONNECTIONS),
  };
}
