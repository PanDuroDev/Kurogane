import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import type { TranscriptCue } from "../../lib/media-tracks";
import { PlayerJsMedia } from "../../lib/player-js-media";

/*
 * A file host's player that speaks Player.js, under the app's own controls,
 * handed to the app as if it were a <video>. Any trouble goes back to
 * EmbeddedPlayer, which has its controls.
 */

type Props = {
  ref: Ref<HTMLVideoElement>;
  /** Its address, already checked. */
  url: string;
  title: string;
  poster?: string;
  /** The lines of the subtitle that is on. */
  lines: readonly TranscriptCue[];
  onToggle: () => void;
  onTrouble: () => void;
};

const LOAD_LIMIT_MS = 25_000;
/** Most file hosts' players never answer: once their page is there, not much is waited. */
const ANSWER_LIMIT_MS = 6000;
/** After Play. */
const PLAY_LIMIT_MS = 15_000;

export function FramedVideo({ ref, url, title, poster, lines, onToggle, onTrouble }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const trouble = useRef(onTrouble);
  trouble.current = onTrouble;
  const [played, setPlayed] = useState(false);
  const [time, setTime] = useState(0);
  const media = useMemo(() => new PlayerJsMedia(() => frame.current?.contentWindow), [url]);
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
      // A sandboxed frame has no origin of its own.
      if (event.origin !== "null" || !frame.current || event.source !== frame.current.contentWindow) return;
      media.receive(event.data);
    };
    const node = frame.current;
    const onLoad = () => {
      if (media.readyState > 0) return;
      media.hail();
      within(ANSWER_LIMIT_MS);
    };
    const onRefused = () => trouble.current();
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
    node?.addEventListener("load", onLoad);
    media.addEventListener("refused", onRefused);
    media.addEventListener("loadedmetadata", settled);
    media.addEventListener("play", onPlay);
    media.addEventListener("pause", settled);
    media.addEventListener("playing", onPlaying);
    media.addEventListener("timeupdate", onTime);
    return () => {
      settled();
      window.removeEventListener("message", onMessage);
      node?.removeEventListener("load", onLoad);
      media.removeEventListener("refused", onRefused);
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
        src={url}
        sandbox="allow-scripts allow-forms allow-presentation"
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
