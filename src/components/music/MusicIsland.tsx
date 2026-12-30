import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import {
  traceIsland,
  type IslandCommand,
  type IslandState,
} from "../../lib/island-protocol";
import { lyricRows, lyricsOffset, sungLine, type LyricRow } from "../../lib/lyrics-timing";
import { readStored, writeStored } from "../../lib/keyboard-words";
import { songLyrics } from "../../lib/music-downloads";
import { formatTime, type MusicLyrics } from "../../lib/music-api";
import { followWithBlur } from "../../lib/island-glass";
import { IS_WINDOWS } from "../../lib/platform";
import { motionReduced } from "../../lib/visual-effects";
import { Goo } from "../../ui/Goo";
import { Icon } from "../../ui/Icon";
import { isLetterboxed, useArtworkAccent, useMusicArt } from "./MusicArt";
import { IslandLyrics } from "./IslandLyrics";
import { LyricLine } from "./LyricLine";
import { SungWords } from "./SungWords";
import { t } from "../../lib/i18n";

/** Buttons go through Rust, which owns this window, to the main window. */
const send = (command: IslandCommand) => void invoke("music_island_command", { command }).catch(() => {});

import { REPEAT_LABELS } from "../../lib/repeat-labels";

/** Whether the listener wants lyrics in the island: "on", or off until they ask. */
const LYRICS_KEY = "kurogane-island-lyrics";

/** How often the island asks Rust for the song. */
const POLL_MS = 500;
/** The same while the pill is away: Rust asks the page itself when it is wanted again. */
const AWAY_POLL_MS = 5000;

declare global {
  interface Window {
    /** Rust calls this as the island is shown or hidden, so its animation starts at once. */
    islandAsk?: () => void;
  }
}

/** The song's time, run forward between updates while it plays. */
function useClock(state: IslandState | null, every: number): number {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (state?.status !== "playing") return;
    const timer = window.setInterval(() => setTick((tick) => tick + 1), every);
    return () => window.clearInterval(timer);
  }, [state?.status, every]);
  return state ? songTime(state) : 0;
}

function songTime(state: IslandState): number {
  const running = state.status === "playing" ? (Date.now() - state.at) / 1000 : 0;
  return state.duration ? Math.min(state.position + running, state.duration) : state.position + running;
}

/** The song's lyrics, when it has any; fetched once per song. */
function useIslandLyrics(track: IslandState["track"]): MusicLyrics | null {
  const [lyrics, setLyrics] = useState<{ id: string; lyrics: MusicLyrics | null } | null>(null);
  const id = track?.id;
  useEffect(() => {
    if (!track) return;
    let current = true;
    songLyrics(track).then(
      (found) => { if (current) setLyrics({ id: track.id, lyrics: found }); },
      () => { if (current) setLyrics({ id: track.id, lyrics: null }); },
    );
    return () => {
      current = false;
    };
    // A new song is a new id; the rest of the track doesn't change with it.
  }, [id]);
  return lyrics && lyrics.id === id ? lyrics.lyrics : null;
}

/** The last cover stays while the next one loads, so a new song doesn't flash the note icon. */
function useHeldArt(src: string | null): { src: string | null; url: string } | null {
  const url = useMusicArt(src);
  const [held, setHeld] = useState<{ src: string | null; url: string } | null>(null);
  useEffect(() => {
    if (url) {
      setHeld({ src, url });
      return;
    }
    const timer = window.setTimeout(() => setHeld(null), src ? 1500 : 0);
    return () => window.clearTimeout(timer);
  }, [src, url]);
  return url ? { src, url } : held;
}

/**
 * The desktop Dynamic Island: a glass pill at the top of the screen, outside
 * the app. Compact, it shows the artwork, the song and a level meter; hovered,
 * it opens to the controls and the song's progress.
 */
export default function MusicIsland() {
  const [state, setState] = useState<IslandState | null>(null);

  useEffect(() => {
    // The song comes from Rust, asked for in a loop: window events between
    // the two windows proved unreliable on Windows.
    let heard = false;
    let busy = false;
    let again = false;
    let closed = false;
    let last = "";
    let away = false;
    let timer: number | undefined;
    traceIsland("island page loaded");
    const ask = () => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      window.clearTimeout(timer);
      invoke<IslandState | null>("music_island_state")
        .then((next) => {
          away = !next || next.shown === false;
          if (!next) {
            // Nothing plays any more: the last song leaves with the pill.
            last = "";
            setState((song) => (song && song.shown !== false ? { ...song, shown: false } : song));
            return;
          }
          if (!heard) traceIsland(`island got the song: ${next.title}`);
          heard = true;
          // Only a change re-renders (the time moves on its own between).
          const key = `${next.title}|${next.subtitle}|${next.artwork}|${next.status}|${Math.round(next.position)}|${next.duration}|${next.shuffle}|${next.repeat}|${next.shown}|${next.tucked}|${next.blurred}`;
          if (key === last) return;
          last = key;
          setState(next);
        })
        .catch(() => {})
        .finally(() => {
          busy = false;
          if (closed) return;
          if (again) {
            again = false;
            ask();
            return;
          }
          timer = window.setTimeout(ask, away ? AWAY_POLL_MS : POLL_MS);
        });
    };
    window.islandAsk = ask;
    ask();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      delete window.islandAsk;
    };
  }, []);

  // On Windows the window is transparent and the pill grows inside it;
  // elsewhere the window is the pill and takes its size.
  const stage = `island-stage${IS_WINDOWS ? "" : " is-fill"}`;
  if (!state) return <div className={stage} aria-hidden="true" />;
  return <IslandPill state={state} stage={stage} send={send} onState={setState} />;
}

/** How near the screen's edge the pill starts to melt into it: its gap at rest (--gap in island.css). */
const GOO_REACH = 8;

/** How long a pill brought down over another app stays after the pointer leaves. */
const PEEK_LINGER_MS = 700;
/** The drop's length (island.css), after which a pointer still there opens the pill. */
const PEEK_DROP_MS = 420;

/**
 * With another app in front the pill rises until only its lower edge shows.
 * Touching that edge brings it down; it goes back up a moment after the
 * pointer leaves, and comes back for good when that app closes or Kurogane returns.
 */
export function useTucked(tucked: boolean, send: (command: IslandCommand) => void) {
  const [peeking, setPeeking] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!tucked) setPeeking(false);
  }, [tucked]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const hidden = tucked && !peeking;
  return {
    hidden,
    /** The pointer came onto the pill. Returns whether this brought it down. */
    enter(): boolean {
      window.clearTimeout(timer.current);
      if (!hidden) return false;
      setPeeking(true);
      send("peek");
      return true;
    },
    leave() {
      window.clearTimeout(timer.current);
      if (!tucked || !peeking) return;
      timer.current = window.setTimeout(() => {
        setPeeking(false);
        send("unpeek");
      }, PEEK_LINGER_MS);
    },
  };
}

/** Above the screen; a circle with the cover; the pill. */
export type IslandPhase = "out" | "dot" | "in";

/** Lets a window that has just been shown draw a frame before the circle drops. */
const START_MS = 50;
/** The longest a new song's cover holds the circle back. */
const COVER_WAIT_MS = 700;
/** The circle's drop (island.css), after which it widens. */
const DROP_MS = 430;
/** The pill's narrowing to a circle, before it rises off the screen.
    Rust hides the window well after both (LEAVE in music/island.rs). */
const NARROW_MS = 300;
/** How long a pill that has just arrived shows its song before it tucks away above another app. */
const GREET_MS = 1900;

/**
 * The island's way in and out: it drops from the screen's edge as a circle
 * with the cover, then widens into the pill, and leaves the same way back.
 * It can turn round at any point.
 */
export function useIslandPhase(shown: boolean, coverReady: boolean): IslandPhase {
  const [phase, setPhase] = useState<IslandPhase>("out");
  const waiting = phase === "out" && !coverReady;
  useEffect(() => {
    const target = shown ? "in" : "out";
    if (phase === target) return;
    if (motionReduced()) {
      setPhase(target);
      return;
    }
    if (phase === "in") {
      setPhase("dot");
      return;
    }
    const wait = !shown ? NARROW_MS : phase === "dot" ? DROP_MS : waiting ? COVER_WAIT_MS : START_MS;
    const timer = window.setTimeout(() => setPhase(phase === "out" ? "dot" : target), wait);
    return () => window.clearTimeout(timer);
  }, [shown, phase, waiting]);
  return phase;
}

/** The pill itself; it opens under the pointer. */
function IslandPill({ state, stage, send, onState }: {
  state: IslandState;
  stage: string;
  send: (command: IslandCommand) => void;
  /** Shows a new time at once, before the player's own update. */
  onState: (state: IslandState) => void;
}) {
  const [wantsOpen, setOpen] = useState(false);
  const [dragAt, setDragAt] = useState<number | null>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const hovered = useRef(false);
  const blurred = Boolean(state.blurred);
  const onMove = useMemo(() => (blurred ? followWithBlur(GOO_REACH) : undefined), [blurred]);
  const art = useHeldArt(state.artwork);
  const shown = state.shown !== false;
  const moving = useIslandPhase(shown, !state.artwork || art?.src === state.artwork);
  // Where the window is the pill itself, it just appears.
  const phase = IS_WINDOWS ? moving : "in";
  const open = wantsOpen && phase === "in";
  const tuck = useTucked(Boolean(state.tucked) && phase !== "out", send);
  // It arrives in full before it tucks away, and leaves from where it is.
  const [greeted, setGreeted] = useState(!IS_WINDOWS);
  useEffect(() => {
    if (phase === "out") setGreeted(false);
    if (phase !== "in") return;
    const timer = window.setTimeout(() => setGreeted(true), GREET_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);
  const away = tuck.hidden && greeted;
  // Until then Rust lets the pointer reach the whole pill.
  useEffect(() => {
    if (away && shown) send("unpeek");
  }, [away]);
  const accent = useArtworkAccent(art?.url ?? null);
  const found = useIslandLyrics(state.track);
  // With the song's rests in between, so a line doesn't stay through a solo.
  const lyrics = useMemo(() => (found?.synced ? { ...found, synced: lyricRows(found.synced) } : found), [found]);
  // Lyrics need a finer clock than the progress bar.
  const [wantsLyrics, setWantsLyrics] = useState(() => readStored(LYRICS_KEY) === "on");
  const rows = lyrics?.synced?.length ? lyrics.synced : null;
  const plain = lyrics?.plain?.trim() || null;
  const hasLyrics = !lyrics?.instrumental && Boolean(rows || plain);
  const showsLyrics = wantsLyrics && hasLyrics;
  const time = useClock(state, showsLyrics && rows ? 200 : 500);
  const lineIndex = state.track ? sungLine(lyrics, state.track.id, time, state.duration) : -1;
  const row: LyricRow | undefined = lyrics?.synced?.[lineIndex];
  const line = showsLyrics && row && !row.rest ? row : null;

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  // Tucked away again, the pill closes with it.
  useEffect(() => {
    if (tuck.hidden) {
      window.clearTimeout(closeTimer.current);
      setOpen(false);
    }
  }, [tuck.hidden]);
  useEffect(() => {
    if (phase !== "in") {
      window.clearTimeout(closeTimer.current);
      setOpen(false);
    } else if (hovered.current) {
      // The pointer was already there as the pill arrived.
      onEnter();
    }
  }, [phase]);

  // A short pause before opening, so passing over the pill doesn't open it,
  // and a longer one before closing, as macOS does.
  const expand = () => {
    window.clearTimeout(closeTimer.current);
    if (open) return;
    closeTimer.current = window.setTimeout(() => {
      setOpen(true);
      send("expand");
    }, 90);
  };
  const collapse = () => {
    window.clearTimeout(closeTimer.current);
    if (!open) return;
    closeTimer.current = window.setTimeout(() => {
      setOpen(false);
      send("collapse");
    }, 380);
  };

  const playing = state.status === "playing" || state.status === "loading";
  const shift = state.track ? lyricsOffset(state.track.id) ?? 0 : 0;
  const lyricClock = () => songTime(state) * 1000 - shift;
  const lyricText = (row: LyricRow) => row.words?.length
    ? (
      <SungWords
        words={row.words}
        clock={lyricClock}
        running={state.status === "playing"}
        follow
      />
    )
    : (
      <LyricLine
        text={row.text}
        from={row.timeMs}
        to={row.endMs ?? lyrics?.synced?.[lineIndex + 1]?.timeMs ?? row.timeMs + 5000}
        clock={lyricClock}
        running={state.status === "playing"}
      />
    );
  const shownTime = dragAt ?? time;
  const shownProgress = state.duration ? Math.min(100, (shownTime / state.duration) * 100) : 0;
  /** Seconds at the pointer on the progress bar. */
  const at = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    return ratio * state.duration;
  };
  const seekTo = (seconds: number) => {
    send({ seek: seconds });
    // Show the new time at once; the app's update follows.
    onState({ ...state, position: seconds, at: Date.now() });
  };

  const onEnter = () => {
    hovered.current = true;
    if (phase !== "in") return;
    if (!tuck.enter()) {
      expand();
      return;
    }
    // Brought down from the edge: it opens once it has landed, if still hovered.
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => { if (hovered.current) expand(); }, PEEK_DROP_MS);
  };
  const onLeave = () => {
    hovered.current = false;
    collapse();
    tuck.leave();
  };

  return (
    <div
      className={`${stage}${state.tucked ? " is-tucked" : ""}${away ? " is-away" : ""}${greeted ? "" : " is-new"}${phase === "in" ? "" : ` is-${phase}`}${blurred ? " is-blurred" : ""}${showsLyrics ? " has-lyrics" : ""}`}
    >
      {/* The shell moves the pill up and down. */}
      <div
        className={`island-shell${open ? " is-open" : ""}`}
        style={(accent ? { "--cover": accent } : {}) as CSSProperties}
        onPointerEnter={onEnter}
        onPointerLeave={onLeave}
      >
        {/* The pill's glass. Where the window is the pill itself, its edges
            aren't the screen's and there is nothing to melt into. */}
        {IS_WINDOWS && <Goo reach={GOO_REACH} onMove={onMove} />}
        <div className={`island${open ? " is-open" : ""}${playing ? " is-playing" : ""}`}>
          <span className="island-glow" aria-hidden="true" />
          {/* At rest: the cover and the level bars, like a Live Activity. */}
          <div className="island-compact" aria-hidden={open}>
            {/* The line being sung takes the title's place, as each line comes. */}
            <span key={line?.timeMs ?? state.title} className={`island-compact-title${line ? " is-lyric" : ""}${line?.words?.length ? " is-sung" : ""}`} dir="auto">
              {line ? lyricText(line) : state.title}
            </span>
          </div>

          {/* Open: the song, its progress and the controls. */}
          <div className="island-expanded" aria-hidden={!open}>
            <div className="island-head">
              <button type="button" className="island-song" tabIndex={open ? 0 : -1} onClick={() => send("open")} title={t("Open in Kurogane")}>
                <span key={state.title} className="island-titles">
                  <span className="island-title" dir="auto">{state.title}</span>
                  <span className="island-subtitle" dir="auto">{state.subtitle}</span>
                </span>
              </button>
            </div>
            {state.live ? (
              <div className="island-live"><span />{t("LIVE")}</div>
            ) : (
              <div className="island-progress">
                <span>{formatTime(shownTime)}</span>
                <div
                  className={`island-bar${dragAt != null ? " is-dragging" : ""}`}
                  role="slider"
                  tabIndex={open ? 0 : -1}
                  aria-label={t("Song position")}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(state.duration)}
                  aria-valuenow={Math.round(shownTime)}
                  aria-valuetext={formatTime(shownTime)}
                  onPointerDown={(event) => {
                    if (!state.duration) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    setDragAt(at(event));
                  }}
                  onPointerMove={(event) => { if (dragAt != null) setDragAt(at(event)); }}
                  onPointerUp={(event) => {
                    if (dragAt == null) return;
                    seekTo(at(event));
                    setDragAt(null);
                  }}
                  onPointerCancel={() => setDragAt(null)}
                  onKeyDown={(event) => {
                    const step = event.key === "ArrowRight" ? 5 : event.key === "ArrowLeft" ? -5 : 0;
                    if (!step || !state.duration) return;
                    event.preventDefault();
                    seekTo(Math.min(state.duration, Math.max(0, time + step)));
                  }}
                >
                  <span className="island-bar-fill" style={{ width: `${shownProgress}%` }} />
                  <span className="island-bar-knob" style={{ left: `${shownProgress}%` }} />
                </div>
                <span>{state.duration ? `-${formatTime(Math.max(0, state.duration - shownTime))}` : "–:––"}</span>
              </div>
            )}
            <div className="island-controls">
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                className="is-mode is-lyrics"
                aria-label={t("Lyrics")}
                title={hasLyrics ? wantsLyrics ? t("Hide lyrics") : t("Show lyrics") : t("No lyrics for this song")}
                aria-pressed={showsLyrics}
                disabled={!hasLyrics}
                onClick={() => {
                  writeStored(LYRICS_KEY, wantsLyrics ? "off" : "on");
                  setWantsLyrics(!wantsLyrics);
                }}
              >
                <Icon name="lyrics" size={16} />
              </button>
              <button type="button" tabIndex={open ? 0 : -1} className="is-mode" aria-label={t("Shuffle")} title={t("Shuffle")} aria-pressed={state.shuffle} disabled={state.live} onClick={() => send("shuffle")}>
                <Icon name="shuffle" size={16} />
              </button>
              <button type="button" tabIndex={open ? 0 : -1} aria-label={t("Previous")} disabled={state.live} onClick={() => send("previous")}>
                <Icon name="skip-previous" size={20} />
              </button>
              <button type="button" tabIndex={open ? 0 : -1} className="is-main" aria-label={playing ? t("Pause") : t("Play")} onClick={() => send("toggle")}>
                <span key={playing ? "pause" : "play"} className="island-swap"><Icon name={playing ? "pause" : "play"} size={24} /></span>
              </button>
              <button type="button" tabIndex={open ? 0 : -1} aria-label={t("Next")} disabled={state.live} onClick={() => send("next")}>
                <Icon name="skip-next" size={20} />
              </button>
              <button type="button" tabIndex={open ? 0 : -1} className="is-mode" aria-label={REPEAT_LABELS[state.repeat]} title={REPEAT_LABELS[state.repeat]} aria-pressed={state.repeat !== "off"} disabled={state.live} onClick={() => send("repeat")}>
                <span key={state.repeat === "one" ? "one" : "all"} className="island-swap"><Icon name={state.repeat === "one" ? "repeat-one" : "repeat"} size={16} /></span>
              </button>
              <button type="button" tabIndex={open ? 0 : -1} className="island-close" aria-label={t("Hide until the next song")} title={t("Hide until the next song")} onClick={() => send("dismiss")}>
                <Icon name="close" size={12} />
              </button>
            </div>
            {showsLyrics && (
              <IslandLyrics
                key={state.track?.id}
                rows={rows}
                plain={plain}
                active={lineIndex}
                open={open}
                running={state.status === "playing"}
                clock={lyricClock}
                onSeek={lineIndex >= 0 ? (ms) => seekTo(Math.max(0, (ms + shift) / 1000)) : undefined}
              />
            )}
          </div>

          {/* One cover and one meter for both sizes: they travel and grow with the pill. */}
          <span className={`island-art${isLetterboxed(art?.src) ? " is-letterboxed" : ""}`} aria-hidden="true">
            {art
              ? <img key={art.url} src={art.url} alt="" draggable={false} />
              : <Icon name={state.live ? "radio" : "music"} size={14} />}
          </span>
          <span className="island-meter" aria-hidden="true">
            <span /><span /><span /><span />
          </span>
        </div>
      </div>
    </div>
  );
}
