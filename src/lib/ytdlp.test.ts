import { afterEach, expect, it, vi } from "vitest";
import { opusInstead } from "./ytdlp";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

const plays = (types: Record<string, CanPlayTypeResult>) =>
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockImplementation((type) => types[type] ?? "");

it("asks for Opus where the WebView plays Opus but not AAC (WebKitGTK without gst-libav)", () => {
  plays({ 'audio/webm; codecs="opus"': "probably" });
  expect(opusInstead()).toBe(true);
});

it("keeps AAC wherever AAC plays", () => {
  plays({ 'audio/mp4; codecs="mp4a.40.2"': "probably", 'audio/webm; codecs="opus"': "probably" });
  expect(opusInstead()).toBe(false);
});

it("keeps AAC when neither is said to play, rather than guessing", () => {
  plays({});
  expect(opusInstead()).toBe(false);
});
