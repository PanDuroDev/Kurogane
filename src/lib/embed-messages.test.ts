import { describe, expect, it } from "vitest";
import { embedAddress, readEmbedMessage, startOrder } from "./embed-messages";

const params = (provider: string, url: string, at: number) =>
  Object.fromEntries(new URL(embedAddress({ type: "embed", provider, url }, at)).searchParams);

describe("embedded players that do not speak Player.js", () => {
  it("reads the same few things from each one's own words", () => {
    const time = { type: "time", position: 5, duration: 60 };
    const place = { currentTime: 5, duration: 60 };
    expect(readEmbedMessage("vidfast", { type: "PLAYER_EVENT", data: { event: "timeupdate", ...place } })).toEqual(time);
    expect(readEmbedMessage("vidfast", { type: "PLAYER_EVENT", data: { event: "ready", stage: "bridge" } })).toBeNull();
    expect(readEmbedMessage("vidfast", { type: "PLAYER_EVENT", data: { event: "error", fatal: true } })).toEqual({ type: "error" });
    expect(readEmbedMessage("vidmario", { type: "PLAYER_EVENT", data: { event: "timeupdate", ...place } })).toEqual(time);
    expect(readEmbedMessage("vidmario", { type: "PLAYER_EVENT", data: { event: "play", currentTime: 0, duration: 0 } })).toBeNull();
    expect(readEmbedMessage("vidmario", { type: "AMBIENT_COLORS", data: {} })).toBeNull();
    expect(readEmbedMessage("filehost", { type: "PLAYER_EVENT", data: { event: "play" } })).toBeNull();
  });

  it("starts where the episode was left, and leaves the next one to the app", () => {
    expect(params("vidfast", "https://vidfast.vc/tv/1/1/1?autoPlay=true&nextButton=true&autoNext=true", 65))
      .toEqual({ autoPlay: "true", startAt: "65" });
    expect(params("vidmario", "https://player.vidmario.net/embed/tv/1/1/1?autoplay=true", 65))
      .toEqual({ autoplay: "true", autonext: "false", showNextEpisode: "false" });
    expect(startOrder("vidmario", 65.4)).toEqual({ type: "SET_TIME", time: 65 });
    expect(startOrder("vidfast", 65)).toBeNull();
    expect(embedAddress({ type: "embed", provider: "filehost", url: "https://voe.sx/e/1" }, 65)).toBe("https://voe.sx/e/1");
  });
});
