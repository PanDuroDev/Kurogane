// Writes the providers' players and media hosts from src/lib/provider-catalog.json
// into both security policies of src-tauri/tauri.conf.json. Run it after changing
// `embeds` or `mediaHosts`: npm run providers:csp
import { readFile, writeFile } from "node:fs/promises";
import { withProviderHosts } from "../src/lib/provider-csp.ts";

const configFile = new URL("../src-tauri/tauri.conf.json", import.meta.url);
const catalog = JSON.parse(await readFile(new URL("../src/lib/provider-catalog.json", import.meta.url), "utf8"));
let text = await readFile(configFile, "utf8");
const { csp, devCsp } = JSON.parse(text).app.security;

let changed = 0;
for (const [name, policy] of Object.entries({ csp, devCsp })) {
  const next = withProviderHosts(catalog, policy);
  for (const directive of ["frame-src", "connect-src"]) {
    if (next[directive] === policy[directive]) continue;
    // Only the one line changes, so the rest of the file keeps its layout.
    const start = text.indexOf(`"${name}": {`);
    const before = `"${directive}": ${JSON.stringify(policy[directive])}`;
    const at = text.indexOf(before, start);
    if (start < 0 || at < 0) throw new Error(`${name} ${directive} was not found in tauri.conf.json`);
    text = text.slice(0, at) + `"${directive}": ${JSON.stringify(next[directive])}` + text.slice(at + before.length);
    changed += 1;
  }
}
if (changed) await writeFile(configFile, text);
console.log(changed ? `Updated ${changed} lines of tauri.conf.json.` : "tauri.conf.json already has every provider host.");
