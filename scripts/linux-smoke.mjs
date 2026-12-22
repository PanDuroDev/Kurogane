// Starts the packaged Linux app on a virtual screen and uses it through
// WebKit's own WebDriver, so what is checked is the installed app itself.
//
//   node scripts/linux-smoke.mjs <app binary or AppImage>
//
// Needs WebKitWebDriver, xdotool, xwininfo/xprop and ffmpeg. SMOKE_BACKEND
// says how the window must be shown: "x11" (default) or "wayland".
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const app = process.argv[2];
if (!app) throw new Error("usage: linux-smoke.mjs <app>");
const backend = process.env.SMOKE_BACKEND ?? "x11";
const shots = process.env.SMOKE_SHOTS ?? join(tmpdir(), "kurogane-smoke");
mkdirSync(shots, { recursive: true });

let failed = 0;
function check(name, ok, seen) {
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${seen === undefined ? "" : `: ${typeof seen === "string" ? seen : JSON.stringify(seen)}`}`);
}
const run = (program, args) => {
  try {
    return execFileSync(program, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60_000 });
  } catch {
    return "";
  }
};
async function until(ask, seconds = 20) {
  const end = Date.now() + seconds * 1000;
  let answer;
  do {
    answer = await ask();
    if (answer) return answer;
    await sleep(250);
  } while (Date.now() < end);
  return answer;
}

// The system's browser, which only writes down how it was started.
const browserLog = join(shots, "browser.txt");
const browser = join(shots, "browser.sh");
rmSync(browserLog, { force: true });
writeFileSync(browser, `#!/bin/sh\n{ echo "url=$1"; env; echo "gio=$(gio version 2>&1)"; echo "gsettings=$(gsettings get org.gnome.desktop.interface color-scheme 2>&1)"; } > "${browserLog}.part"\nmv "${browserLog}.part" "${browserLog}"\n`, { mode: 0o755 });

const programs = join(homedir(), ".local/share/applications");
mkdirSync(programs, { recursive: true });
writeFileSync(join(programs, "smoke-browser.desktop"), `[Desktop Entry]\nType=Application\nName=Smoke browser\nExec=${browser} %u\nMimeType=x-scheme-handler/http;x-scheme-handler/https;\n`);
run("xdg-mime", ["default", "smoke-browser.desktop", "x-scheme-handler/https", "x-scheme-handler/http"]);

const port = 4477;
const driver = spawn("WebKitWebDriver", [`--port=${port}`], {
  env: { ...process.env, TAURI_AUTOMATION: "true", TAURI_WEBVIEW_AUTOMATION: "true" },
  stdio: ["ignore", "inherit", "inherit"],
});
let session = "";
async function ask(method, path, body) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const { value } = await response.json();
  if (!response.ok) throw new Error(`${value?.error}: ${value?.message}`);
  return value;
}
/** Runs an async function's source in the page and returns its answer. */
const page = (body, ...args) =>
  ask("POST", `/session/${session}/execute/async`, {
    script: `const done = arguments[arguments.length - 1]; const args = [...arguments].slice(0, -1);
      const invoke = (name, input) => window.__TAURI_INTERNALS__.invoke(name, input);
      (async () => { ${body} })().then((value) => done({ value }), (error) => done({ error: String(error?.message ?? error) }));`,
    args,
  });

/** An X11 window's place and size, by its title. */
function x11(title) {
  const text = run("xwininfo", ["-name", title]);
  const number = (label) => Number(new RegExp(`${label}:\\s+(-?\\d+)`).exec(text)?.[1]);
  return text ? { id: /Window id: (\S+)/.exec(text)?.[1], x: number("Absolute upper-left X"), y: number("Absolute upper-left Y"), width: number("Width"), height: number("Height"), shown: text.includes("IsViewable") } : null;
}
const screenshot = (name) => ask("GET", `/session/${session}/screenshot`).then((png) => writeFileSync(join(shots, `${name}.png`), Buffer.from(png, "base64"))).catch(() => {});

try {
  await until(() => fetch(`http://127.0.0.1:${port}/status`).then((answer) => answer.ok, () => false));
  const created = await ask("POST", "/session", { capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: app, args: [] } } } });
  session = created.sessionId;
  await ask("POST", `/session/${session}/timeouts`, { script: 45_000 });

  // --- The page ---------------------------------------------------------------
  const drawn = await until(async () => (await page("return document.querySelector('#root')?.childElementCount > 0 && document.body.innerText.trim().length > 20")).value);
  check("the page is drawn", drawn === true);
  console.log("page:", JSON.stringify(await page("return { agent: navigator.userAgent, scale: devicePixelRatio, size: [innerWidth, innerHeight], h264: document.createElement('video').canPlayType('video/mp4; codecs=\"avc1.42E01E, mp4a.40.2\"'), opus: document.createElement('audio').canPlayType('audio/webm; codecs=opus'), mse: typeof MediaSource }")));
  await screenshot("main");

  // --- The window ---------------------------------------------------------------
  const main = x11("Kurogane");
  check(`the window is on ${backend}`, backend === "x11" ? main?.shown === true : main === null, main);
  if (main) {
    console.log(run("xprop", ["-id", main.id, "WM_CLASS", "_NET_WM_STATE", "_MOTIF_WM_HINTS"]).trim());
    check("the window's class is the one the desktop entries name", run("xprop", ["-id", main.id, "WM_CLASS"]).includes('"kurogane-app"'));

    // Drag the right edge 100 pixels outwards.
    run("xdotool", ["windowmove", main.id, "40", "40"]);
    await sleep(700);
    const before = x11("Kurogane");
    const edge = [before.x + before.width - 2, before.y + 300];
    run("xdotool", ["mousemove", ...edge.map(String), "sleep", "0.3", "mousedown", "1", "sleep", "0.3", "mousemove", String(edge[0] + 50), String(edge[1]), "sleep", "0.2", "mousemove", String(edge[0] + 100), String(edge[1]), "sleep", "0.3", "mouseup", "1"]);
    await sleep(700);
    const after = x11("Kurogane");
    // GNOME's compositor doesn't follow xdotool's pointer.
    if (process.env.SMOKE_NO_POINTER) console.log("skip dragging the edge");
    else check("dragging the edge resizes the window", Math.abs(after.width - before.width - 100) <= 6 && after.height === before.height, { before: before.width, after: after.width });

    const screen = run("xdotool", ["getdisplaygeometry"]).trim();
    await page("await invoke('plugin:window|set_fullscreen', { label: 'main', value: true })");
    await sleep(1500);
    const full = x11("Kurogane");
    check("fullscreen fills the screen", `${full.width} ${full.height}` === screen, full);
    await page("await invoke('plugin:window|set_fullscreen', { label: 'main', value: false })");
    await sleep(1500);
    check("leaving fullscreen gives the size back", x11("Kurogane").width === after.width, x11("Kurogane"));
  }

  // --- The music island ---------------------------------------------------------
  const island = await page("await invoke('music_island_set', { state: { title: 'Song', artist: 'Someone', playing: true }, show: true }); return true");
  check("the island opens", island.value === true, island.error);
  await sleep(3000);
  if (main) {
    const [screenWidth] = run("xdotool", ["getdisplaygeometry"]).split(" ").map(Number);
    const centred = (at) => at && Math.abs(at.x + at.width / 2 - screenWidth / 2) <= 1;
    const pill = x11("Kurogane Now Playing");
    check("the island is a 230x32 pill at the top centre", pill?.shown && pill.width === 230 && pill.height === 32 && centred(pill) && pill.y === 8, pill);
    const state = run("xprop", ["-id", pill?.id ?? "0", "_NET_WM_STATE"]).trim();
    check("the island is kept above other windows", state.includes("_NET_WM_STATE_ABOVE"), state);
    await page("await invoke('music_island_command', { command: 'expand' })");
    await sleep(1000);
    const open = x11("Kurogane Now Playing");
    check("it opens to 360x150", open?.width === 360 && open.height === 150 && centred(open), open);
    await page("await invoke('music_island_command', { command: 'collapse' })");
    await sleep(1000);
    const closed = x11("Kurogane Now Playing");
    check("and closes to the pill again", closed?.width === 230 && closed.height === 32 && centred(closed), closed);
  }
  run("import", ["-window", "root", join(shots, "screen.png")]);
  await page("await invoke('music_island_set', { state: null, show: false })");

  // --- A downloaded episode -------------------------------------------------------
  const id = "0123abcd-0123-4abc-8def-0123456789ab";
  const folder = join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local/share"), "app.kurogane.player", "episodes");
  mkdirSync(folder, { recursive: true });
  const video = join(folder, `${id}.mp4`);
  run("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=24", "-f", "lavfi", "-i", "sine", "-t", "40", "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "3M", "-pix_fmt", "yuv420p", "-c:a", "aac", video]);
  check("a test episode was made", existsSync(video));
  const play = (src, seek) => page(`
    const video = document.createElement('video');
    video.muted = true; video.src = args[0]; document.body.append(video);
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    video.play().catch(() => {});
    for (let i = 0; i < 60 && !(video.currentTime > 1) && !video.error; i++) await wait(250);
    const started = video.currentTime;
    if (!video.error && args[1]) { video.currentTime = args[1]; for (let i = 0; i < 60 && !(video.currentTime > args[1] + 1) && !video.error; i++) await wait(250); }
    const seen = { started, time: video.currentTime, length: video.duration, width: video.videoWidth, error: video.error && [video.error.code, video.error.message] };
    video.remove(); return seen;`, src, seek);
  const address = await page("return (window.__KUROGANE_STREAM__ ?? 'stream://localhost/') + encodeURIComponent(args[0])", `episode/${id}`);
  const seen = await play(address.value, 25);
  check("a downloaded episode plays and seeks", seen.value?.started > 1 && seen.value.time > 26 && Math.abs(seen.value.length - 40) < 1, seen);
  rmSync(video, { force: true });

  // --- Outside programs -------------------------------------------------------------
  const opened = await page("await invoke('plugin:opener|open_url', { url: 'https://example.org/' }); return true");
  await until(() => existsSync(browserLog), 10);
  const log = existsSync(browserLog) ? readFileSync(browserLog, "utf8") : "";
  check("a link opens in the browser", log.includes("url=https://example.org/"), opened.error);
  const ours = log.split("\n").filter((line) => /^(LD_LIBRARY_PATH|GTK_|GDK_|GIO_|GST_|GSETTINGS|XDG_DATA_DIRS|PYTHON|PERL|QT_|PATH|WEBKIT|gio|gsettings)/.test(line));
  console.log(ours.map((line) => `  browser: ${line}`).join("\n"));
  check("the browser doesn't get the AppImage's libraries", !/^LD_LIBRARY_PATH=.*(\.mount_|appimage_extracted)/m.test(log));

  // --- The entry for links --------------------------------------------------------------
  const entry = join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local/share"), "applications", "kurogane-app-handler.desktop");
  const text = existsSync(entry) ? readFileSync(entry, "utf8") : "";
  check("kurogane:// links are registered with an icon", /^Icon=kurogane-app$/m.test(text) && /^StartupWMClass=kurogane-app$/m.test(text), text);

  check("the app is still running", (await page("return true")).value === true);
} catch (error) {
  check("the run reached its end", false, error.message);
} finally {
  if (session) await ask("DELETE", `/session/${session}`).catch(() => {});
  driver.kill();
}
console.log(failed ? `${failed} checks failed` : "All checks passed");
process.exitCode = failed ? 1 : 0;
