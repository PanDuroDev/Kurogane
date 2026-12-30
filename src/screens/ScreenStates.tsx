import { BackButton } from "../ui/Button";
import { t } from "../lib/i18n";

export function AnimeSkeleton({ onBack }: { onBack?: () => void }) {
  return (
    <div className="anime-page" role="status" aria-label={t("Loading anime details")}>
      {onBack && <BackButton className="page-back" onClick={onBack} />}
      <section className="anime-head">
        <div className="anime-info">
          <span className="skeleton-detail-poster" />
          <span className="skeleton-heading wide" />
          <span className="skeleton-meta" />
          <span className="skeleton-copy" />
          <span className="skeleton-action" />
        </div>
      </section>
      <section className="episodes">
        <div className="section-head"><span className="skeleton-heading" /></div>
        <div className="ep-grid">
          {Array.from({ length: 8 }, (_, index) => <div className="episode-skeleton" key={index}><i /><span /></div>)}
        </div>
      </section>
    </div>
  );
}

export function WatchSkeleton({ onBack }: { onBack: () => void }) {
  return (
    <div className="watch-page" role="status" aria-label={t("Loading episode")}>
      <div className="watch-layout">
        <div className="watch-main">
          <BackButton className="watch-back" onClick={onBack} />
          <div className="watch-player-skeleton" />
          <div className="watch-bar"><span className="skeleton-heading" /></div>
        </div>
        <aside className="watch-side">
          <div className="section-head"><span className="skeleton-heading" /></div>
          <div className="side-list">
            {Array.from({ length: 7 }, (_, index) => <div className="episode-skeleton" key={index}><i /><span /></div>)}
          </div>
        </aside>
      </div>
    </div>
  );
}
