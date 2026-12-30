import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PlayerJsMedia } from "./player-js-media";

function create() {
  const postMessage = vi.fn();
  const media = new PlayerJsMedia(() => ({ postMessage }) as unknown as Window);
  const events: string[] = [];
  for (const type of ["loadedmetadata", "playing", "pause", "ended", "refused"]) {
    media.addEventListener(type, () => events.push(type));
  }
  const say = (event: string, value?: unknown) => media.receive(JSON.stringify({ context: "player.js", event, value }));
  const sent = () => postMessage.mock.calls.map(([message]) => {
    const { method, value } = JSON.parse(message as string) as { method: string; value?: unknown };
    return value === undefined ? [method] : [method, value];
  });
  media.src = "https://sendvid.com/embed/a";
  return { media, events, say, sent };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it("is worked like a <video> once it says it is ready", () => {
  const { media, events, say, sent } = create();
  media.volume = 0.4;
  expect(sent()).toEqual([]);
  say("ready", { methods: ["play", "pause", "setCurrentTime", "setVolume"] });
  expect(sent()).toContainEqual(["addEventListener", "timeupdate"]);
  expect(events).toEqual([]);
  say("getDuration", 600);
  expect(events).toEqual(["loadedmetadata"]);
  expect(media.duration).toBe(600);
  expect(sent()).toContainEqual(["setVolume", 40]);
  media.currentTime = 200;
  void media.play();
  expect(sent().slice(-2)).toEqual([["setCurrentTime", 200], ["play"]]);
  say("timeupdate", { seconds: 200.5, duration: 600 });
  say("timeupdate", { seconds: 200.8, duration: 600 });
  expect(media.currentTime).toBe(200.8);
  expect(events).toContain("playing");
  media.pause();
  expect(sent().slice(-1)).toEqual([["pause"]]);
});

it("begins without a length, and learns it while playing", () => {
  const { media, events, say } = create();
  say("ready");
  vi.advanceTimersByTime(1500);
  expect(events).toEqual(["loadedmetadata"]);
  void media.play();
  say("timeupdate", { seconds: 1, duration: 600 });
  expect(media.duration).toBe(600);
});

it("refuses a player that can't be worked, and one that fails", () => {
  const { events, say, sent } = create();
  say("ready", { methods: ["getVolume"] });
  expect(events).toEqual(["refused"]);
  expect(sent()).toEqual([]);
  const other = create();
  other.say("ready");
  other.say("error");
  expect(other.events).toContain("refused");
});

it("keeps its speed, and ignores what isn't Player.js", () => {
  const { media, events } = create();
  media.playbackRate = 2;
  expect(media.playbackRate).toBe(1);
  for (const data of ["not json", "null", { event: "ready" }, 3]) media.receive(data);
  expect(events).toEqual([]);
});
