import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { CINESRC_ORIGIN, CineSrcMedia } from "../../lib/cinesrc-media";
import type { TranscriptCue } from "../../lib/media-tracks";
import { isRecord } from "../../lib/values";

/*
 * CineSrc's player under the app's own controls, handed to the app as if it were
 * a <video>. Any trouble goes back to EmbeddedPlayer, which has its controls.
 */

type Props = {
  ref: Ref<HTMLVideoElement>;
  /** An address of cinesrc.st, already checked. */
  url: string;
  title: string;
  poster?: string;
  /** The app has subtitles of its own for it, so CineSrc's stay off. */
  hasSubtitles: boolean;
  /** The lines of the subtitle that is on. */
  lines: readonly TranscriptCue[];
  onToggle: () => void;
  onTrouble: () => void;
};

const LOAD_LIMIT_MS = 25_000;
/** After Play, or after an error: it may still find another of its servers. */
const PLAY_LIMIT_MS = 15_000;

function playerUrl(address: string, hasSubtitles: boolean): string {
  const url = new URL(address);
  for (const name of ["controls", "autoplay", "autonext", "continueprompt"]) url.searchParams.set(name, "false");
  if (hasSubtitles) url.searchParams.set("subtitles", "off");
  return url.toString();
}

export function CineSrcVideo({ ref, url, title, poster, hasSubtitles, lines, onToggle, onTrouble }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const trouble = useRef(onTrouble);
  trouble.current = onTrouble;
  const [played, setPlayed] = useState(false);
  const [time, setTime] = useState(0);
  const media = useMemo(() => new CineSrcMedia(() => frame.current?.contentWindow), [url]);
  useImperativeHandle(ref, () => media as unknown as HTMLVideoElement, [media]);

  useEffect(() => {
    let limit = 0;
    const within = (ms: number) => {
      window.clearTimeout(limit);
      limit = window.setTimeout(() => trouble.current(), ms);
    };
    const settled = () => window.clearTimeout(limit);
    within(LOAD_LIMIT_MS);

    const onMessage = (event: MessageEvent<unknown>) => {
      if (event.origin !== CINESRC_ORIGIN || !frame.current || event.source !== frame.current.contentWindow) return;
      if (isRecord(event.data) && event.data.type === "cinesrc:error") within(PLAY_LIMIT_MS);
      media.receive(event.data);
    };
    let begun = false;
    const onPlay = () => { if (!begun) within(PLAY_LIMIT_MS); };
    const onPlaying = () => {
      begun = true;
      settled();
      setPlayed(true);
    };
    const onTime = () => {
      if (begun && !media.seeking) settled();
      setTime(media.currentTime);
    };
    window.addEventListener("message", onMessage);
    media.addEventListener("loadedmetadata", settled);
    media.addEventListener("play", onPlay);
    media.addEventListener("pause", settled);
    media.addEventListener("playing", onPlaying);
    media.addEventListener("timeupdate", onTime);
    return () => {
      settled();
      window.removeEventListener("message", onMessage);
      media.removeEventListener("loadedmetadata", settled);
      media.removeEventListener("play", onPlay);
      media.removeEventListener("pause", settled);
      media.removeEventListener("playing", onPlaying);
      media.removeEventListener("timeupdate", onTime);
      media.close();
    };
  }, [media]);

  const line = lines.filter((cue) => cue.start <= time && time < cue.end).map((cue) => cue.text).join("\n");

  return (
    <div className="player-framed" onClick={onToggle}>
      <iframe
        ref={frame}
        src={playerUrl(url, hasSubtitles)}
        title={title}
        tabIndex={-1}
        allow="autoplay; encrypted-media"
        referrerPolicy="no-referrer"
        loading="eager"
      />
      {!played && poster && <img src={poster} alt="" />}
      {line && <p className="player-lines" dir="auto">{line}</p>}
    </div>
  );
}
