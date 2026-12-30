import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { writeAppControlsPreference } from "../../lib/app-controls";
import Player from "./Player";

const url = "https://shahiid-anime.net/episodes/paper-harbor-ep-1/";
const title = "Paper Harbor, episode 1";
/** Another host in each test: one that didn't answer is not asked again. */
let host = "";

vi.mock("../../lib/api", async (original) => ({
  ...await original<typeof import("../../lib/api")>(),
  skips: vi.fn(() => Promise.resolve({ ranges: [], autoRanges: [] })),
  episode: vi.fn(() => {
    const src = `https://${host}/embed/a`;
    return Promise.resolve({
      sources: [{
        label: "Server", res: null, premium: false, src, providerId: "shahiid", serverId: host, serverName: "Server",
        target: { type: "embed", provider: "filehost", url: src },
      }],
      poster: "", thumbs: "",
    });
  }),
}));

function open() {
  return render(
    <Player
      url={url} animeName="Paper Harbor" animeImage="" episode={{ number: 1, name: "Episode 1", url }}
      progressIdentity={{ providerId: "shahiid", mediaId: "shahiid:season:paper-harbor", mediaUrl: "https://shahiid-anime.net/seasons/paper-harbor/" } as never}
      onNext={vi.fn()} onProgressSaved={vi.fn()}
    />,
  );
}

async function frame() {
  const node = await screen.findByTitle(title) as HTMLIFrameElement;
  const postMessage = vi.fn();
  Object.defineProperty(node.contentWindow!, "postMessage", { configurable: true, value: postMessage });
  const say = (event: string, value?: unknown) => act(() => {
    window.dispatchEvent(new MessageEvent("message", {
      origin: "null", source: node.contentWindow, data: JSON.stringify({ context: "player.js", event, value }),
    }));
  });
  const methods = () => postMessage.mock.calls.map(([sent]) => (JSON.parse(sent as string) as { method: string }).method);
  return { node, say, methods };
}

const embedded = () => document.querySelector(".player")!.classList.contains("is-embedded");

beforeEach(() => {
  localStorage.clear();
  writeAppControlsPreference(true);
});
afterEach(() => { vi.useRealTimers(); });

it("leaves a file host its own controls unless the setting is on", async () => {
  host = "videa.hu";
  writeAppControlsPreference(false);
  open();
  await frame();
  expect(embedded()).toBe(true);
});

it("works a file host's player that speaks Player.js", async () => {
  host = "sendvid.com";
  const user = userEvent.setup();
  open();
  const { node, say, methods } = await frame();
  expect(embedded()).toBe(false);
  expect(node.getAttribute("sandbox")).toBe("allow-scripts allow-forms allow-presentation");
  say("ready", { methods: ["play", "pause", "setCurrentTime"] });
  say("getDuration", 1200);
  await user.click(screen.getAllByRole("button", { name: "Play" })[0]!);
  expect(methods()).toContain("play");
  say("timeupdate", { seconds: 12, duration: 1200 });
  expect(document.querySelector(".controls .time")!.textContent).toContain("0:12");
  await user.click(screen.getAllByRole("button", { name: "Pause" })[0]!);
  await waitFor(() => expect(methods()).toContain("pause"));
});

it("gives a player that never answers its own controls back, and asks its host no more", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  host = "voe.sx";
  const first = open();
  const { node } = await frame();
  expect(embedded()).toBe(false);
  await act(async () => {});
  act(() => { node.dispatchEvent(new Event("load")); });
  await act(async () => { await vi.advanceTimersByTimeAsync(6100); });
  expect(embedded()).toBe(true);
  expect((screen.getByTitle(title) as HTMLIFrameElement).src).toBe("https://voe.sx/embed/a");
  first.unmount();
  open();
  await frame();
  expect(embedded()).toBe(true);
});
