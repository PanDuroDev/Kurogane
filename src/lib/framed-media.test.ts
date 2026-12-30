import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FramedMedia } from "./framed-media";

class TestMedia extends FramedMedia {
  readonly commands: unknown[][] = [];
  constructor() { super(() => null); }
  protected send(command: string, args: unknown[]): void { this.commands.push([command, ...args]); }
}

function create() {
  const media = new TestMedia();
  const events: string[] = [];
  for (const type of ["loadedmetadata", "play", "playing", "pause", "waiting", "seeked", "ended"]) {
    media.addEventListener(type, () => events.push(type));
  }
  const say = (type: string, rest = {}) => media.receive({ type: `media:${type}`, ...rest });
  const sent = () => media.commands;
  media.src = "https://player.example/embed/1";
  return { media, events, say, sent };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it("opens as a <video> does and sends its volume and speed once it can take them", () => {
  const { media, events, say, sent } = create();
  media.volume = 0.4;
  media.playbackRate = 1.5;
  expect(sent()).toEqual([]);
  say("loadedmetadata", { duration: 600 });
  expect(events).toEqual(["loadedmetadata"]);
  expect(media.duration).toBe(600);
  expect(sent()).toEqual([["setVolume", 0.4], ["setMuted", false], ["setPlaybackRate", 1.5]]);
});

it("starts at the saved place and tells no other time before it is there", () => {
  const { media, events, say, sent } = create();
  say("loadedmetadata", { duration: 600 });
  media.currentTime = 200;
  expect(sent()).not.toContainEqual(["seek", 200]);
  void media.play();
  expect(sent().slice(-2)).toEqual([["seek", 200], ["play"]]);
  say("timeupdate", { currentTime: 0.3, duration: 600 });
  expect(media.currentTime).toBe(200);
  say("timeupdate", { currentTime: 200.5, duration: 600 });
  say("timeupdate", { currentTime: 200.8, duration: 600 });
  expect(media.currentTime).toBe(200.8);
  expect(events).toContain("playing");
});

it("waits when it goes quiet, and ends once", () => {
  const { media, events, say } = create();
  say("loadedmetadata", { duration: 600 });
  void media.play();
  say("timeupdate", { currentTime: 1, duration: 600 });
  events.length = 0;
  vi.advanceTimersByTime(3100);
  expect(events).toEqual(["waiting"]);
  say("timeupdate", { currentTime: 1.2, duration: 600 });
  expect(events).toEqual(["waiting", "playing"]);
  say("pause");
  vi.advanceTimersByTime(10_000);
  expect(events).toEqual(["waiting", "playing", "pause"]);
  void media.play();
  events.length = 0;
  say("ended");
  say("ended");
  expect(events).toEqual(["pause", "ended"]);
  expect(media.currentTime).toBe(600);
});

it("goes back to its place when it begins anew", () => {
  const { media, say, sent } = create();
  say("loadedmetadata", { duration: 600 });
  void media.play();
  say("timeupdate", { currentTime: 90, duration: 600 });
  say("loadedmetadata", { duration: 601 });
  expect(sent().slice(-1)[0]).toEqual(["seek", 90]);
  say("timeupdate", { currentTime: 0, duration: 601 });
  expect(media.currentTime).toBe(90);
});
