import { CardGrid } from "../components/anime/Catalog";
import type { Card } from "../lib/api";
import { usePersonalLibrary, useWatchlist } from "../lib/use-personal-library";
import { BrowseButton, EmptyState } from "../ui/EmptyState";
import { PageHeader } from "../ui/Heading";
import { SelectionTools, useSelection } from "../ui/Selection";
import { countOf, t } from "../lib/i18n";

export default function WatchlistScreen({
  open,
  onBrowse,
}: {
  open: (url: string) => void;
  onBrowse: () => void;
}) {
  const library = usePersonalLibrary();
  const records = useWatchlist();
  const items: Card[] = records.map((item) => ({
    name: item.name,
    url: item.url,
    image: item.image,
    providerId: item.providerId,
    mediaId: item.mediaId,
    canonicalWorkId: item.canonicalWorkId,
  }));
  const selection = useSelection(items.map((item) => item.url));
  const remove = (urls: string[] | "all") => {
    const gone = urls === "all" ? null : new Set(urls);
    for (const record of records) if (!gone || gone.has(record.url)) library.remove("watchlist", record);
  };

  return (
    <section className="results watchlist-page" aria-labelledby="watchlist-heading">
      <PageHeader
        id="watchlist-heading"
        title={t("Watchlist")}
        count={items.length > 0 && countOf(items.length, "title")}
        actions={<SelectionTools selection={selection} total={items.length} noun="title" listName={t("Watchlist")} onRemove={remove} />}
      />
      {items.length ? (
        <CardGrid items={items} open={open} selection={selection} />
      ) : (
        <EmptyState icon="bookmark" title={t("Your Watchlist is empty")} actions={<BrowseButton onClick={onBrowse} />}>
          {t("Save titles to watch later.")}
        </EmptyState>
      )}
    </section>
  );
}
