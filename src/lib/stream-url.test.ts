import { afterEach, expect, it } from "vitest";
import { isStreamUrl, streamUrl } from "./stream-url";

afterEach(() => { delete window.__KUROGANE_STREAM__; });

it("uses the stream protocol where the WebView plays it", () => {
  expect(streamUrl("episode/a")).toBe("http://stream.localhost/episode%2Fa");
  expect(isStreamUrl("http://stream.localhost/episode%2Fa")).toBe(true);
  expect(isStreamUrl("stream://localhost/https%3A%2F%2Fa")).toBe(true);
  expect(isStreamUrl("http://127.0.0.1:9/key/a")).toBe(false);
  expect(isStreamUrl(null)).toBe(false);
});

it("uses the app's own server on Linux", () => {
  window.__KUROGANE_STREAM__ = "http://127.0.0.1:4000/key/";
  const address = streamUrl("https://cdn.example/a b.mp4");
  expect(address).toBe("http://127.0.0.1:4000/key/https%3A%2F%2Fcdn.example%2Fa%20b.mp4");
  expect(isStreamUrl(address)).toBe(true);
  expect(isStreamUrl("http://127.0.0.1:4000/other/a")).toBe(false);
});
