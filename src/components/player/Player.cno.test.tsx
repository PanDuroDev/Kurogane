import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { writeAppControlsPreference } from "../../lib/app-controls";
import { writePreferredPlaybackServer } from "../../lib/source-servers";
import Player from "./Player";

const ORIGIN = "https://cinesrc.st";
const url = "https://cno.to/tv/7/1/1";
const title = "Made up, episode 1";
const subtitles = [{ id: "en", label: "English", language: "en", format: "vtt", url: "https://cno.to/api/subs/file/1.vtt", isDefault: true }];

vi.mock("../../lib/api", async (original) => ({
  ...await original<typeof import("../../lib/api")>(),
  skips: vi.fn(() => Promise.resolve({ ranges: [], autoRanges: [] })),
  loadSubtitleTrack: vi.fn(() => Promise.resolve("WEBVTT\n\n00:00:10.000 --> 00:00:20.000\nA made-up line\n")),
  episode: vi.fn(() => Promise.resolve({
    sources: [
      ["ani", "Anime Player", "https://ani.pm/embed/ani/1/1/sub?autonext=0"],
      ["cinesrc", "Player 1", "https://cinesrc.st/embed/tv/7?s=1&e=1&autoplay=true"],
      ["vidfast", "Player 2", "https://vidfast.vc/tv/7/1/1?autoPlay=true"],
    ].map(([provider, label, src]) => ({
      label, res: null, premium: false, src, providerId: "cno", serverId: provider, serverName: label, subtitles,
      target: { type: "embed", provider, url: src },
    })),
    poster: "", thumbs: "",
  })),
}));

async function open() {
  render(
    <Player
      url={url} animeName="Made up" animeImage="" episode={{ number: 1, name: "Episode 1", url }}
      progressIdentity={{ providerId: "cno", mediaId: "cno:tv:7", mediaUrl: "https://cno.to/tv/7" } as never}
      onNext={vi.fn()} onProgressSaved={vi.fn()}
    />,
  );
  const frame = await screen.findByTitle(title) as HTMLIFrameElement;
  const source = frame.contentWindow!;
  const postMessage = vi.fn();
  Object.defineProperty(source, "postMessage", { configurable: true, value: postMessage });
  const say = (type: string, rest = {}) => act(() => {
    window.dispatchEvent(new MessageEvent("message", { origin: ORIGIN, source, data: { type: `cinesrc:${type}`, ...rest } }));
  });
  const commands = () => postMessage.mock.calls.map(([sent]) => sent.command);
  return { frame, say, commands };
}

const shown = () => new URL((screen.getByTitle(title) as HTMLIFrameElement).src);
const embedded = () => document.querySelector(".player")!.classList.contains("is-embedded");

beforeEach(() => {
  localStorage.clear();
  URL.createObjectURL = () => "blob:made-up";
  URL.revokeObjectURL = () => undefined;
  writeAppControlsPreference(true);
});

it("keeps CNo's first server and its player unless the setting is on", async () => {
  writeAppControlsPreference(false);
  await open();
  expect(shown().hostname).toBe("ani.pm");
  expect(embedded()).toBe(true);
});

it("opens the server that takes the app's controls and works it with them", async () => {
  const user = userEvent.setup();
  const { say, commands } = await open();
  expect(shown().hostname).toBe("cinesrc.st");
  expect(shown().searchParams.get("controls")).toBe("false");
  expect(shown().searchParams.get("subtitles")).toBe("off");
  expect(embedded()).toBe(false);
  await act(async () => {});
  say("loadedmetadata", { duration: 1200 });
  await user.click(screen.getAllByRole("button", { name: "Play" })[0]!);
  expect(commands()).toContain("play");
  say("play");
  say("timeupdate", { currentTime: 12, duration: 1200 });
  expect(document.querySelector(".controls .time")!.textContent).toContain("0:12");
  await waitFor(() => expect(document.querySelector(".player-lines")?.textContent).toBe("A made-up line"));
  say("timeupdate", { currentTime: 25, duration: 1200 });
  expect(document.querySelector(".player-lines")).toBeNull();
  await user.keyboard("{ArrowRight}");
  expect(commands()).toContain("seek");
  await user.click(screen.getAllByRole("button", { name: "Pause" })[0]!);
  await waitFor(() => expect(commands()).toContain("pause"));
});

it("goes back to the server's own controls when it never loads", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await open();
    await act(async () => { await vi.advanceTimersByTimeAsync(25_100); });
    expect(shown().hostname).toBe("cinesrc.st");
    expect(shown().searchParams.get("controls")).toBeNull();
    expect(embedded()).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps the server the user chose", async () => {
  writePreferredPlaybackServer("cno", "cno:tv:7", "vidfast");
  await open();
  expect(shown().hostname).toBe("vidfast.vc");
  expect(embedded()).toBe(true);
});
