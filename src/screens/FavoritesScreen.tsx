import { CardGrid } from "../components/anime/Catalog";
import { usePersonalLibrary } from "../lib/use-personal-library";
import { BrowseButton, EmptyState } from "../ui/EmptyState";
import { PageHeader } from "../ui/Heading";
import { SelectionTools, useSelection } from "../ui/Selection";
import { countOf, t } from "../lib/i18n";

export default function FavoritesScreen({ open, onBrowse }: { open: (url: string) => void; onBrowse?: () => void }) {
  const library = usePersonalLibrary();
  const items = library.entries.filter((record) => record.lists.includes("favorites"));
  const selection = useSelection(items.map((item) => item.url));
  const remove = (urls: string[] | "all") => {
    const gone = urls === "all" ? null : new Set(urls);
    for (const item of items) if (!gone || gone.has(item.url)) library.remove("favorites", item);
  };
  return (
    <section className="results favorites-page" aria-labelledby="favorites-heading">
      <PageHeader
        id="favorites-heading"
        title={t("Favorites")}
        count={items.length > 0 && countOf(items.length, "title")}
        actions={<SelectionTools selection={selection} total={items.length} noun="title" listName={t("Favorites")} onRemove={remove} />}
      />
      {items.length ? (
        <CardGrid items={items} open={open} selection={selection} />
      ) : (
        <EmptyState icon="heart" title={t("No favorites yet")} actions={onBrowse && <BrowseButton onClick={onBrowse} />}>
          {t("Save a title from its card or details page and it will appear here.")}
        </EmptyState>
      )}
    </section>
  );
}
