import { IS_LINUX_DESKTOP } from "./platform";
import { said } from "./i18n.ts";

/**
 * On Linux the WebView (WebKitGTK) plays video through GStreamer, and H.264
 * video and AAC sound need its libav plugin, which Fedora and openSUSE leave
 * out (RPM Fusion and Packman carry it). Without it every source fails the
 * same way, so the player names the fix instead of blaming the servers.
 */
export function missingDecoderHint(linux = IS_LINUX_DESKTOP): string | null {
  if (!linux || typeof document === "undefined") return null;
  const video = document.createElement("video");
  if (typeof video.canPlayType !== "function") return null;
  if (video.canPlayType('video/mp4; codecs="avc1.42E01E"') !== "") return null;
  return said("This system can't play H.264 video. Install GStreamer's libav plugin (gstreamer1.0-libav on Ubuntu, gstreamer1-plugin-libav from RPM Fusion on Fedora), then restart Kurogane.");
}
