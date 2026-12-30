import { useLayoutEffect, useRef, useState } from "react";
import type { AnimeMetadata } from "../../lib/api";
import { figure, said, saidGenre, t } from "../../lib/i18n";

const STATUS_LABELS: Record<string, string> = {
  current: t("Airing"),
  finished: t("Finished"),
  upcoming: t("Upcoming"),
  unreleased: t("Unreleased"),
  tba: t("To Be Announced"),
};

export const metadataLabel = (value: string) =>
  value.replace(/[-_]+/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());

/** What to know about a title at a glance, on one line: score, length, season and status. */
export function TitleFacts({ metadata, length, className = "" }: {
  metadata?: AnimeMetadata | null;
  /** "Movie", or how many episodes or seasons there are. */
  length?: string;
  className?: string;
}) {
  const score = typeof metadata?.score === "number" && Number.isFinite(metadata.score) ? metadata.score : null;
  const season = metadata?.season ? said(metadataLabel(metadata.season)) : null;
  const year = metadata?.year;
  const facts = [
    length,
    season && year ? t("{season} {year}", { season, year }) : season ?? (year ? String(year) : null),
    metadata?.status ? said(STATUS_LABELS[metadata.status.toLowerCase()] ?? metadataLabel(metadata.status)) : null,
  ].filter((fact): fact is string => Boolean(fact));
  if (score === null && facts.length === 0) return null;
  return (
    <ul className={`title-facts ${className}`.trim()}>
      {score !== null && <li className="title-score"><span className="sr-only">{t("Score")} </span>{figure(`${(score / 10).toFixed(1)} / 10`)}</li>}
      {facts.map((fact) => <li key={fact}>{fact}</li>)}
    </ul>
  );
}

export function TitleGenres({ genres }: { genres: string[] }) {
  if (genres.length === 0) return null;
  return (
    <ul className="title-genres" aria-label={t("Genres")}>
      {genres.map((genre) => <li key={genre} dir="auto">{saidGenre(genre)}</li>)}
    </ul>
  );
}

/** The story, cut to a few lines. A button shows the rest when there is more. */
export function Synopsis({ text }: { text: string }) {
  const words = useRef<HTMLParagraphElement>(null);
  const [cut, setCut] = useState(false);
  // Which text was opened, so another title starts closed.
  const [opened, setOpened] = useState<string | null>(null);
  const open = opened === text;
  useLayoutEffect(() => {
    const element = words.current;
    if (!element || open) return;
    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, open]);
  return (
    <div className="synopsis">
      <p ref={words} className={open ? "is-open" : undefined} dir="auto">{text}</p>
      {(cut || open) && (
        <button className="synopsis-more" type="button" aria-expanded={open} onClick={() => setOpened(open ? null : text)}>
          {open ? t("Show less") : t("Show more")}
        </button>
      )}
    </div>
  );
}
