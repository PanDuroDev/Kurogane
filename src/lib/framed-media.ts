import { isRecord } from "./values.ts";

/*
 * Another site's player in a frame, answering like a <video> element, as
 * YouTubeMedia does for YouTube. A subclass reads the player's own messages
 * into the few below ("media:play" and so on) and sends it the commands.
 */

/** A report this near to where it was sent comes from after the jump. */
const SEEK_NEAR_S = 3;
const SEEK_LIMIT_MS = 4000;
/** It says nothing when it waits for data: no news for this long means it does. */
const QUIET_MS = 3000;

const amount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

export abstract class FramedMedia extends EventTarget {
  src = "";
  currentSrc = "";
  duration = NaN;
  readyState = 0;
  paused = true;
  ended = false;
  seeking = false;
  readonly error = null;
  /** Its subtitles are not told of. The app draws the provider's (FramedVideo). */
  readonly textTracks = Object.assign(new EventTarget(), { length: 0 });
  readonly buffered: TimeRanges = { length: 0, start: () => 0, end: () => 0 };

  protected readonly frame: () => Window | null | undefined;
  private ready = false;
  private started = false;
  private position = 0;
  private rate = 1;
  private level = 1;
  private silent = false;
  private seekTimer: ReturnType<typeof setTimeout> | null = null;
  private quietTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(frame: () => Window | null | undefined) {
    super();
    this.frame = frame;
  }

  // --- what a <video> has ---

  get currentTime(): number { return this.position; }
  set currentTime(value: number) {
    if (!Number.isFinite(value)) return;
    this.position = Math.max(0, this.duration > 0 ? Math.min(value, this.duration) : value);
    this.ended = false;
    this.seeking = true;
    this.emit("seeking");
    if (this.seekTimer) clearTimeout(this.seekTimer);
    // Before it first plays it stays where it is: it starts there.
    if (this.started) {
      this.command("seek", this.position);
      this.seekTimer = setTimeout(() => this.landed(), SEEK_LIMIT_MS);
    } else {
      queueMicrotask(() => this.landed());
    }
  }

  get playbackRate(): number { return this.rate; }
  set playbackRate(value: number) {
    this.rate = value;
    this.command("setPlaybackRate", value);
  }

  get volume(): number { return this.level; }
  set volume(value: number) {
    if (value === this.level) return;
    this.level = value;
    this.command("setVolume", value);
    this.emit("volumechange");
  }

  get muted(): boolean { return this.silent; }
  set muted(value: boolean) {
    if (value === this.silent) return;
    this.silent = value;
    this.command("setMuted", value);
    this.emit("volumechange");
  }

  load(): void {
    if (this.ready && this.src) queueMicrotask(() => this.announce());
  }

  removeAttribute(name: string): void {
    if (name !== "src") return;
    this.src = "";
    this.currentSrc = "";
  }

  play(): Promise<void> {
    if (!this.paused) return Promise.resolve();
    this.paused = false;
    this.ended = false;
    this.emit("play");
    this.wait();
    if (!this.started) {
      this.started = true;
      if (this.position >= 1) this.currentTime = this.position;
    }
    this.command("play");
    return Promise.resolve();
  }

  pause(): void {
    if (this.paused) return;
    this.command("pause");
    this.stopped();
  }

  // --- what the player says ---

  /** Takes one of the messages above, already known to come from the frame. */
  receive(data: unknown): void {
    if (!isRecord(data)) return;
    switch (data.type) {
      case "media:loadedmetadata":
        this.lasts(data.duration);
        this.ready = true;
        // It says this again when it changes its server, and begins anew.
        this.command("setVolume", this.level);
        this.command("setMuted", this.silent);
        this.command("setPlaybackRate", this.rate);
        if (this.readyState === 0) this.announce();
        else if (this.started && this.position >= 1) this.currentTime = this.position;
        break;
      case "media:play":
        if (!this.paused) break;
        this.started = true;
        this.paused = false;
        this.ended = false;
        this.emit("play");
        this.wait();
        break;
      case "media:pause":
        if (!this.paused && !this.ended) this.stopped();
        break;
      case "media:seeked":
        if (this.seeking && this.started) this.landed();
        break;
      case "media:timeupdate":
        this.lasts(data.duration);
        if (amount(data.currentTime) && this.started && !this.ended) this.moved(data.currentTime);
        break;
      case "media:ended":
        if (!this.started || this.ended) break;
        if (this.duration > 0) this.position = this.duration;
        this.ended = true;
        this.emit("timeupdate");
        if (!this.paused) this.stopped();
        this.emit("ended");
        break;
    }
  }

  /** The frame is gone. What it last said stays, to be saved. */
  close(): void {
    if (this.seekTimer) clearTimeout(this.seekTimer);
    if (this.quietTimer) clearTimeout(this.quietTimer);
  }

  private emit(type: string): void { this.dispatchEvent(new Event(type)); }

  private command(command: string, ...args: unknown[]): void {
    if (this.ready) this.send(command, args);
  }

  /** Sends the player a command: play, pause, seek, setVolume, setMuted or setPlaybackRate. */
  protected abstract send(command: string, args: unknown[]): void;

  /** Says the episode is there, as a <video> does once it has read the file's head. */
  private announce(): void {
    if (!this.src) return;
    this.currentSrc = this.src;
    this.readyState = Math.max(this.readyState, 1);
    this.emit("loadedmetadata");
    this.emit("durationchange");
    this.emit("canplay");
  }

  private lasts(duration: unknown): void {
    if (!amount(duration) || duration === 0 || duration === this.duration) return;
    this.duration = duration;
    if (this.readyState > 0) this.emit("durationchange");
  }

  private wait(): void {
    this.readyState = Math.min(this.readyState, 1);
    this.emit("waiting");
  }

  private stopped(): void {
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.paused = true;
    this.emit("pause");
  }

  private landed(): void {
    if (!this.seeking) return;
    if (this.seekTimer) clearTimeout(this.seekTimer);
    this.seekTimer = null;
    this.seeking = false;
    this.emit("seeked");
    this.emit("timeupdate");
  }

  private moved(time: number): void {
    if (this.seeking) {
      if (Math.abs(time - this.position) > SEEK_NEAR_S) return;
      this.position = time;
      this.landed();
      return;
    }
    if (time === this.position) return;
    this.position = time;
    if (!this.paused) {
      if (this.readyState < 4) {
        this.readyState = 4;
        this.emit("playing");
      }
      if (this.quietTimer) clearTimeout(this.quietTimer);
      this.quietTimer = setTimeout(() => { if (!this.paused) this.wait(); }, QUIET_MS);
    }
    this.emit("timeupdate");
  }
}
