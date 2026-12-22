import { PageHeader } from "../ui/Heading";
import { Icon, type IconName } from "../ui/Icon";

/** The phone's Library tab: the way to each saved list. Wider windows list them in the sidebar. */
export default function LibraryScreen({ items, onOpen }: {
  items: ReadonlyArray<{ destination: string; label: string; icon: IconName }>;
  onOpen: (destination: string) => void;
}) {
  return (
    <section className="library-page" aria-labelledby="library-heading">
      <PageHeader id="library-heading" title="Library" />
      <ul className="library-list library-links">
        {items.map((item) => (
          <li className="library-row" key={item.destination}>
            <button className="library-row-button" type="button" onClick={() => onOpen(item.destination)}>
              <Icon name={item.icon} size={22} />
              <span className="library-row-title">{item.label}</span>
              <Icon name="chevron-right" size={18} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
