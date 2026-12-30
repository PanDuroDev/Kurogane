import { notify } from "../../lib/toasts";
import { Icon } from "../../ui/Icon";
import { usePersonalLibrary, type PersonalLibraryAnime } from "../../lib/use-personal-library";
import { t } from "../../lib/i18n";

type FavoriteButtonProps = {
  anime: PersonalLibraryAnime;
  className?: string;
  labelled?: boolean;
};

export default function FavoriteButton({
  anime,
  className = "",
  labelled = false,
}: FavoriteButtonProps) {
  const library = usePersonalLibrary();
  const isFavorite = library.has("favorites", anime);
  const title = anime.name?.trim() || t("this anime");
  const label = isFavorite
    ? t("Remove {title} from Favorites", { title })
    : t("Add {title} to Favorites", { title });

  const toggle = () => {
    const saved = isFavorite
      ? library.remove("favorites", anime)
      : library.add("favorites", anime);
    if (!saved) notify({ id: "favorites", title: t("Couldn't save your Favorites"), text: t("They could not be saved on this device.") });
  };

  return (
    <>
      <button
        className={["favorite-toggle", className].filter(Boolean).join(" ")}
        type="button"
        aria-label={label}
        aria-pressed={isFavorite}
        title={label}
        onClick={toggle}
      >
        {labelled ? (
          <>
            <Icon name="heart" size={16} />
            <span><span className="action-verb">{isFavorite ? t("Remove from") : t("Add to")} </span>{t("Favorites")}</span>
          </>
        ) : (
          <Icon name="heart" size={20} />
        )}
      </button>
    </>
  );
}
