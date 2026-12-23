import { CineSrcMedia } from "./cinesrc-media";
import { isRecord } from "./values.ts";

/*
 * A file host's player, answering like a <video> element, when it speaks
 * Player.js: the messages by which a player lets the page around it work it
 * (https://github.com/embedly/player.js). Many hosts don't, and say nothing.
 */

const VERSION = "0.0.11";
const EVENTS = ["play", "pause", "ended", "timeupdate", "seeked", "error"];
/** Without these the app's controls would do nothing. */
const NEEDED = ["play", "pause", "setCurrentTime"];
/** A player that doesn't tell its length may still tell it while it plays. */
const LENGTH_LIMIT_MS = 1500;

export class PlayerJsMedia extends CineSrcMedia {
  private answered = false;
  private known = false;
  private lengthTimer: ReturnType<typeof setTimeout> | null = null;

  /** It has no word for the speed: the app sees that asking changes nothing. */
  override get playbackRate(): number { return 1; }
  override set playbackRate(_value: number) { /* see above */ }

  /** Asks whether it is there, for a player that was ready before it was heard. */
  hail(): void {
    if (!this.answered) this.post("addEventListener", "ready");
  }

  /** Takes a message of the frame. Says "refused" when it can't be worked. */
  override receive(data: unknown): void {
    let message = data;
    if (typeof message === "string") {
      try {
        message = JSON.parse(message) as unknown;
      } catch {
        return;
      }
    }
    if (!isRecord(message) || message.context !== "player.js") return;
    const { event, value } = message;
    if (event === "ready") {
      if (this.answered) return;
      const methods = isRecord(value) && Array.isArray(value.methods) ? value.methods : NEEDED;
      if (!NEEDED.every((method) => methods.includes(method))) {
        this.refuse();
        return;
      }
      this.answered = true;
      for (const name of EVENTS) this.post("addEventListener", name);
      this.post("getDuration");
      this.lengthTimer = setTimeout(() => this.begin(null), LENGTH_LIMIT_MS);
      return;
    }
    if (!this.answered) return;
    if (event === "error") this.refuse();
    else if (event === "getDuration") this.begin(value);
    else if (event === "timeupdate" && isRecord(value)) {
      this.begin(value.duration);
      super.receive({ type: "cinesrc:timeupdate", currentTime: value.seconds, duration: value.duration });
    } else if (event === "play" || event === "pause" || event === "ended" || event === "seeked") {
      this.begin(null);
      super.receive({ type: `cinesrc:${event}` });
    }
  }

  override close(): void {
    if (this.lengthTimer) clearTimeout(this.lengthTimer);
    super.close();
  }

  protected override send(command: string, [value]: unknown[]): void {
    if (command === "play" || command === "pause") this.post(command);
    else if (command === "seek") this.post("setCurrentTime", value);
    else if (command === "setVolume") this.post("setVolume", Math.round(Number(value) * 100));
    else if (command === "setMuted") this.post(value ? "mute" : "unmute");
  }

  private begin(duration: unknown): void {
    if (this.known) return;
    this.known = true;
    if (this.lengthTimer) clearTimeout(this.lengthTimer);
    super.receive({ type: "cinesrc:loadedmetadata", duration });
  }

  private refuse(): void { this.dispatchEvent(new Event("refused")); }

  private post(method: string, value?: unknown): void {
    // Its frame is sandboxed, so it has no origin to name: the message goes to that window alone.
    this.frame()?.postMessage(JSON.stringify({
      context: "player.js",
      version: VERSION,
      method,
      value,
      listener: "kurogane-controls",
    }), "*");
  }
}
