import { describe, expect, it } from "vitest";
import { embedAddress, readEmbedMessage } from "./embed-messages";

const params = (provider: string, url: string, at: number) =>
  Object.fromEntries(new URL(embedAddress({ type: "embed", provider, url }, at)).searchParams);

describe("embedded players that do not speak Player.js", () => {
  it("reads the same few things from each one's own words", () => {
    const time = { type: "time", position: 5, duration: 60 };
    const place = { currentTime: 5, duration: 60 };
    expect(readEmbedMessage("cinesrc", { type: "cinesrc:loadedmetadata", duration: 60 })).toEqual({ type: "ready" });
    expect(readEmbedMessage("cinesrc", { type: "cinesrc:timeupdate", ...place })).toEqual(time);
    expect(readEmbedMessage("cinesrc", { type: "cinesrc:error", error: "x" })).toBeNull();
    expect(readEmbedMessage("vidfast", { type: "PLAYER_EVENT", data: { event: "timeupdate", ...place } })).toEqual(time);
    expect(readEmbedMessage("vidfast", { type: "PLAYER_EVENT", data: { event: "ready", stage: "bridge" } })).toEqual({ type: "listening" });
    expect(readEmbedMessage("vidfast", { type: "PLAYER_EVENT", data: { event: "error", fatal: true } })).toEqual({ type: "error" });
    expect(readEmbedMessage("ani", { ns: "anipm.player", v: 1, event: "timeupdate", data: place })).toEqual(time);
    expect(readEmbedMessage("ani", { ns: "anipm.player", v: 1, event: "ended", data: {} })).toEqual({ type: "ended" });
    expect(readEmbedMessage("filehost", { type: "cinesrc:play" })).toBeNull();
    expect(readEmbedMessage("ani", "ended")).toBeNull();
  });

  it("tells an episode opened inside the frame, the full screen button and the volume apart", () => {
    expect(readEmbedMessage("cinesrc", { type: "cinesrc:nextepisode", source: "button" })).toEqual({ type: "next" });
    expect(readEmbedMessage("cinesrc", { type: "cinesrc:nextepisode", source: "episode-selector" })).toEqual({ type: "elsewhere" });
    expect(readEmbedMessage("cinesrc", { type: "cinesrc:response", command: "getVolume", result: 0.8 })).toEqual({ type: "volume", level: 80 });
    expect(readEmbedMessage("cinesrc", { type: "cinesrc:response", command: "getDuration", result: 60 })).toBeNull();
    expect(readEmbedMessage("vidfast", { type: "vidfast:fullscreen-click", action: "enter" })).toEqual({ type: "fullscreen" });
  });

  it("starts where the episode was left, and leaves the next one to the app", () => {
    expect(params("cinesrc", "https://cinesrc.st/embed/movie/1?autoplay=true", 65.4))
      .toEqual({ autoplay: "true", autonext: "false", color: "#ffffff", t: "65", continueprompt: "false" });
    expect(params("vidfast", "https://vidfast.vc/tv/1/1/1?autoPlay=true&nextButton=true&autoNext=true", 65))
      .toMatchObject({
        autoPlay: "true", startAt: "65", autoNext: "false", nextButton: "false",
        chromecastPosition: "top-left", fullscreenBehavior: "external", theme: "ffffff",
      });
    // Left out, VidFast goes on by itself.
    expect(params("vidfast", "https://vidfast.vc/tv/1/1/1", 0)).toMatchObject({ autoNext: "false", nextButton: "false" });
    expect(params("ani", "https://ani.pm/embed/ani/1/1/sub?autonext=0", 65)).toEqual({ autonext: "0", start: "65" });
    expect(params("ani", "https://ani.pm/embed/ani/1/1/sub?autonext=0", 0)).toEqual({ autonext: "0" });
    expect(embedAddress({ type: "embed", provider: "filehost", url: "https://voe.sx/e/1" }, 65)).toBe("https://voe.sx/e/1");
  });
});
