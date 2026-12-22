import { convertFileSrc } from "@tauri-apps/api/core";

declare global {
  interface Window {
    /** Where the Linux app serves its own files (src-tauri/src/stream_server.rs). */
    __KUROGANE_STREAM__?: string;
  }
}

/**
 * The address of one of the app's own `stream` files: a downloaded episode, or
 * a video whose server wants a Referer that <video> can't send. Rust answers
 * it on http://stream.localhost/ (Windows, Android) or stream://localhost/
 * (Apple). WebKitGTK's player refuses stream://, so Linux uses 127.0.0.1.
 */
export function streamUrl(path: string): string {
  const server = window.__KUROGANE_STREAM__;
  return server ? server + encodeURIComponent(path) : convertFileSrc(path, "stream");
}

export function isStreamUrl(value: string | null | undefined): boolean {
  if (typeof value !== "string") return false;
  const server = window.__KUROGANE_STREAM__;
  return ["http://stream.localhost/", "https://stream.localhost/", "stream://localhost/", ...(server ? [server] : [])]
    .some((start) => value.startsWith(start));
}
