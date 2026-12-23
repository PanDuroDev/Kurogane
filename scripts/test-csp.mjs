import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const config = JSON.parse(await readFile("src-tauri/tauri.conf.json", "utf8"));
const security = config.app?.security;
// The players and stream hosts the policies may name are the providers' own.
const catalog = JSON.parse(await readFile("src/lib/provider-catalog.json", "utf8"));
const origins = (hosts) => hosts.map((host) => `https://${host}`);
assert.ok(security, "Tauri security configuration must exist");

function sources(policy, directive) {
  const value = policy?.[directive];
  assert.equal(typeof value, "string", `${directive} must be a string`);
  return new Set(value.trim().split(/\s+/));
}

function assertExactSources(policy, directive, expected) {
  const actual = sources(policy, directive);
  assert.deepEqual(actual, new Set(expected), `${directive} must match its explicit allowlist`);
}

const production = security.csp;
assert.ok(production && typeof production === "object", "Production CSP must be enabled");
assertExactSources(production, "default-src", ["'self'"]);
assertExactSources(production, "base-uri", ["'self'"]);
assertExactSources(production, "object-src", ["'none'"]);
const embeddedPlayerOrigins = origins(Object.values(catalog.embeds).flatMap(({ hosts }) => hosts));
const mediaOrigins = origins(catalog.providers.flatMap(({ mediaHosts }) => mediaHosts));
assertExactSources(production, "frame-src", embeddedPlayerOrigins);
assert.ok(!sources(production, "frame-src").has("https:"), "Frame sources must name explicit hosts");
assertExactSources(production, "form-action", ["'self'"]);
assertExactSources(production, "script-src", ["'self'"]);
assertExactSources(production, "style-src", ["'self'"]);
assertExactSources(production, "style-src-attr", ["'unsafe-inline'"]);
assertExactSources(production, "font-src", ["'self'", "data:"]);
// HLS.js fetches playlists and media segments through connect-src. Keep an
// explicit host list: a provider's own are `mediaHosts` in its catalogue entry.
assertExactSources(production, "connect-src", [
  "'self'",
  "ipc:",
  "http://ipc.localhost",
  "https://api.github.com",
  ...mediaOrigins
]);
assert.ok(!sources(production, "connect-src").has("https:"), "Connect sources must name explicit hosts");
assert.ok(!sources(production, "connect-src").has("http:"), "Network requests must not allow plain HTTP");
assertExactSources(production, "img-src", [
  "'self'",
  "data:",
  "blob:",
  "https://media.kitsu.app",
  "https://media.kitsu.io",
  "https://artworks.thetvdb.com",
  "https://image.tmdb.org",
  "https://cdn.anidb.net",
  "https://cdn.nogitsu.com",
  "https://thumbnails.vid3rb.com"
]);

// Anime3rb's Rust parser accepts media sources from dynamic HTTPS CDNs, while
// rejecting non-HTTPS URLs, credentials, non-default ports, IP literals and local hostnames.
// The scheme source is therefore intentionally broad, but HTTP and wildcard sources remain denied.
// The app's own `stream` protocol serves referer-locked files (ArabSeed).
assertExactSources(production, "media-src", ["'self'", "blob:", "https:", "http://stream.localhost", "stream:"]);
assert.ok(!sources(production, "media-src").has("http:"), "Media must not allow plain HTTP");
for (const directive of ["script-src", "style-src"]) {
  const allowed = sources(production, directive);
  assert.ok(!allowed.has("'unsafe-inline'"), `${directive} must not allow unsafe inline content`);
  assert.ok(!allowed.has("'unsafe-eval'"), `${directive} must not allow eval`);
}
for (const [directive, policy] of Object.entries(production)) {
  assert.ok(!sources(production, directive).has("*"), `${directive} must not use wildcard sources`);
}

const development = security.devCsp;
assert.ok(development && typeof development === "object", "Development CSP must be explicit");
assertExactSources(development, "frame-src", embeddedPlayerOrigins);
assert.ok(!sources(development, "frame-src").has("*"), "Development frames must use an explicit host allowlist");
assert.ok(!sources(development, "frame-src").has("https:"), "Development frames must name explicit hosts");

assertExactSources(development, "connect-src", [
  "'self'",
  "ipc:",
  "http://ipc.localhost",
  "ws:",
  "https://api.github.com",
  ...mediaOrigins
]);
assert.ok(!sources(development, "connect-src").has("https:"), "Connect sources must name explicit hosts");
assert.ok(!sources(development, "connect-src").has("http:"), "Network requests must not allow plain HTTP");
assertExactSources(development, "style-src", ["'self'", "'unsafe-inline'"]);
assertExactSources(development, "script-src", ["'self'"]);
assertExactSources(development, "media-src", ["'self'", "blob:", "https:", "http://stream.localhost", "stream:"]);
// Linux alone plays its own files over 127.0.0.1 (src-tauri/src/stream_server.rs), and changes nothing else.
const linux = JSON.parse(await readFile("src-tauri/tauri.linux.conf.json", "utf8")).app.security;
for (const policy of [linux.csp, linux.devCsp]) {
  assert.deepEqual(Object.keys(policy), ["media-src"]);
  assertExactSources(policy, "media-src", [...sources(production, "media-src"), "http://127.0.0.1:*"]);
}

assertExactSources(development, "img-src", [
  "'self'",
  "data:",
  "blob:",
  "https://media.kitsu.app",
  "https://media.kitsu.io",
  "https://artworks.thetvdb.com",
  "https://image.tmdb.org",
  "https://cdn.anidb.net",
  "https://cdn.nogitsu.com",
  "https://thumbnails.vid3rb.com"
]);

console.log("CSP configuration checks passed.");
