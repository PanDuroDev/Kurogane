import { Button } from "./Button";
import { Icon } from "./Icon";
import { t } from "../lib/i18n";

/**
 * Episodes shown per page on the title page and in the watch page's list.
 * Paging keeps long series from lagging phones; twelve fills grids of 2, 3, 4 or 6 columns without a ragged last row.
 */
export const EPISODES_PER_PAGE = 12;

/** One page of a long list. A page past the end is the last one. */
export function pageOf<T>(items: T[], asked: number, perPage: number): { page: number; shown: T[] } {
  const page = Math.min(asked, Math.max(1, Math.ceil(items.length / perPage)));
  return { page, shown: items.slice((page - 1) * perPage, page * perPage) };
}

/** Pages through a long list of episodes. Shows nothing when they fit on one page. */
export function EpisodePager({ page, perPage, total, className = "", onPage }: {
  page: number;
  perPage: number;
  total: number;
  className?: string;
  onPage: (page: number) => void;
}) {
  if (total <= perPage) return null;
  const pages = Math.ceil(total / perPage);
  const first = (page - 1) * perPage + 1;
  const last = Math.min(total, page * perPage);
  return (
    <nav className={`episode-pagination ${className}`.trim()} aria-label={t("Episode pages")}>
      <Button variant="ghost" className="episode-page-arrow is-previous" aria-label={t("Previous episodes")} disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <Icon name="chevron-right" size={18} />
      </Button>
      <span className="episode-pagination-info" aria-live="polite">
        <span className="episode-range" dir="ltr" aria-label={t("Episodes {first} to {last} of {total}", { first, last, total })}>{first}–{last} / {total}</span>
        <span className="episode-page-number" dir="ltr" aria-label={t("Page {page} of {pages}", { page, pages })}>{page} / {pages}</span>
      </span>
      <Button variant="ghost" className="episode-page-arrow" aria-label={t("Next episodes")} disabled={page >= pages} onClick={() => onPage(page + 1)}>
        <Icon name="chevron-right" size={18} />
      </Button>
    </nav>
  );
}
