import { afterEach, expect, it, vi } from "vitest";
import { missingDecoderHint } from "./linux-codecs";

afterEach(() => vi.restoreAllMocks());

const h264 = (answer: CanPlayTypeResult) =>
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockImplementation(() => answer);

it("names the missing plugin on Linux when H.264 can't play", () => {
  h264("");
  expect(missingDecoderHint(true)).toContain("libav");
});

it("says nothing when H.264 plays, or off Linux", () => {
  h264("probably");
  expect(missingDecoderHint(true)).toBeNull();
  h264("");
  expect(missingDecoderHint(false)).toBeNull();
});
