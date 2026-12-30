import { useEffect, useRef, useState } from "react";
import { animeMetadata, type AnimeMetadata, type Card } from "../../lib/api";
import { englishOr } from "../../lib/english-text";
import { usePersonalLibrary } from "../../lib/use-personal-library";
import { watchlistAnimeForCard } from "./Catalog";
import { Icon } from "../../ui/Icon";
import { Img } from "../Img";
import { figure, isRtl, t } from "../../lib/i18n";

const KITSU_IMAGE = /^https:\/\/media\.kitsu\.(app|io)\//;
const STATUS_LABELS: Record<string, string> = {
  current: t("Airing"),
  finished: t("Finished"),
  upcoming: t("Upcoming"),
};

/**
 * The large featured title at the top of Home, like the spotlight banner in
 * anime streaming apps: wide artwork, title, a short synopsis and actions.
 * With more than one title, dots or a sideways swipe go between them.
 */
export function HomeSpotlight({ items, onOpen }: { items: Card[]; onOpen: (item: Card) => void }) {
  const [index, setIndex] = useState(0);
  const swipeFrom = useRef<{ x: number; y: number } | null>(null);
  const item = items[index] ?? items[0];
  const [metadata, setMetadata] = useState<AnimeMetadata | null>(null);
  const library = usePersonalLibrary();
  const saved = watchlistAnimeForCard(item);
  const inWatchlist = saved ? library.has("watchlist", saved) : false;

  useEffect(() => {
    let live = true;
    setMetadata(null);
    animeMetadata(item.url, item.name)
      .then((value) => { if (live) setMetadata(value); })
      .catch(() => {});
    return () => { live = false; };
  }, [item.url, item.name]);

  const banner = metadata?.banner && KITSU_IMAGE.test(metadata.banner) ? metadata.banner : null;
  const synopsis = englishOr(metadata?.synopsis, "");
  const facts = [
    metadata?.year ? String(metadata.year) : null,
    metadata?.status ? STATUS_LABELS[metadata.status] ?? null : null,
    typeof metadata?.score === "number" ? figure(`${(metadata.score / 10).toFixed(1)} / 10`) : null,
  ].filter((fact): fact is string => Boolean(fact));

  return (
    <section className={`home-spotlight${banner ? " has-banner" : ""}`} aria-labelledby="home-spotlight-title"
      onTouchStart={(event) => { swipeFrom.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }}
      onTouchEnd={(event) => {
        const from = swipeFrom.current;
        swipeFrom.current = null;
        if (!from) return;
        const x = (event.changedTouches[0].clientX - from.x) * (isRtl() ? -1 : 1);
        if (Math.abs(x) < 48 || Math.abs(x) < Math.abs(event.changedTouches[0].clientY - from.y)) return;
        setIndex((index + (x < 0 ? 1 : items.length - 1)) % items.length);
      }}>
      <div className="home-spotlight-art" aria-hidden="true">
        {banner
          ? <img src={banner} alt="" referrerPolicy="no-referrer" />
          : <Img src={item.image} fallbackSrc={metadata?.poster} className="home-spotlight-blur" />}
      </div>
      <div className="home-spotlight-poster" aria-hidden="true">
        <Img src={item.image} fallbackSrc={metadata?.poster} />
      </div>
      <div className="home-spotlight-copy">
        <p className="home-spotlight-eyebrow">{t("Spotlight")}</p>
        <h2 id="home-spotlight-title" dir="auto">{item.name}</h2>
        {facts.length > 0 && (
          <p className="home-spotlight-facts">
            {facts.map((fact) => <span key={fact}>{fact}</span>)}
          </p>
        )}
        {synopsis && <p className="home-spotlight-synopsis">{synopsis}</p>}
        <div className="home-spotlight-actions">
          <button className="primary" type="button" onClick={() => onOpen(item)}>
            <Icon name="play" size={16} /> {t("Watch now")}
          </button>
          {saved && (
            <button
              className="ghost"
              type="button"
              aria-pressed={inWatchlist}
              aria-label={inWatchlist ? t("In Watchlist") : t("Add to Watchlist")}
              title={inWatchlist ? t("In Watchlist") : t("Add to Watchlist")}
              onClick={() => (inWatchlist ? library.remove("watchlist", saved) : library.add("watchlist", saved))}
            >
              <Icon name={inWatchlist ? "check" : "plus"} size={20} />
            </button>
          )}
        </div>
      </div>
      {items.length > 1 && (
        <div className="home-spotlight-dots" role="group" aria-label={t("Spotlight titles")}>
          {items.map((entry, at) => (
            <button key={entry.url} type="button" aria-label={entry.name} aria-current={at === index ? "true" : undefined}
              onClick={() => setIndex(at)} />
          ))}
        </div>
      )}
    </section>
  );
}
