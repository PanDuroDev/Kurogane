import { CardGrid } from "../components/anime/Catalog";
import type { Card } from "../lib/api";
import { countOf } from "../lib/text";
import { useWatchlist } from "../lib/use-personal-library";
import { BrowseButton, EmptyState } from "../ui/EmptyState";
import { PageHeader } from "../ui/Heading";

export default function WatchlistScreen({
  open,
  onBrowse,
}: {
  open: (url: string) => void;
  onBrowse: () => void;
}) {
  const items: Card[] = useWatchlist().map((item) => ({
    name: item.name,
    url: item.url,
    image: item.image,
    providerId: item.providerId,
    mediaId: item.mediaId,
    canonicalWorkId: item.canonicalWorkId,
  }));

  return (
    <section className="results watchlist-page" aria-labelledby="watchlist-heading">
      <PageHeader id="watchlist-heading" title="Watchlist" count={items.length > 0 && countOf(items.length, "title")} />
      {items.length ? (
        <CardGrid items={items} open={open} />
      ) : (
        <EmptyState icon="bookmark" title="Your Watchlist is empty" actions={<BrowseButton onClick={onBrowse} />}>
          Save titles to watch later.
        </EmptyState>
      )}
    </section>
  );
}
