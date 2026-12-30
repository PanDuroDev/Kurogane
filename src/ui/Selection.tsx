import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { BACK_DISMISSAL_PRIORITY, registerBackDismissal } from "../lib/navigation-history";
import { usePhoneWidth } from "../lib/phone-width";
import { Button } from "./Button";
import { ConfirmSheet } from "./ConfirmSheet";
import { ContextMenu, type ContextMenuPoint } from "./ContextMenu";
import { Icon } from "./Icon";
import { countOf, isRtl, t } from "../lib/i18n";

/**
 * Choosing items of a saved list to remove them. `keys` are the list's items
 * as they are now: a chosen item that leaves the list is no longer chosen.
 */
export type Selection = {
  active: boolean;
  selected: ReadonlySet<string>;
  start: () => void;
  stop: () => void;
  toggle: (key: string) => void;
  isSelected: (key: string) => boolean;
  /** Every item chosen, or none if they all were. */
  toggleAll: () => void;
  allSelected: boolean;
};

export function useSelection(keys: readonly string[]): Selection {
  const [active, setActive] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const keyText = keys.join("\n");
  const present = useMemo(() => new Set(keys), [keyText]); // eslint-disable-line react-hooks/exhaustive-deps
  const selected = useMemo(() => new Set([...chosen].filter((key) => present.has(key))), [chosen, present]);
  const allSelected = present.size > 0 && selected.size === present.size;

  // An emptied list has nothing left to choose from.
  useEffect(() => {
    if (present.size === 0) setActive(false);
  }, [present]);

  const start = useCallback(() => { setChosen(new Set()); setActive(true); }, []);
  const stop = useCallback(() => { setActive(false); setChosen(new Set()); }, []);
  const toggle = useCallback((key: string) => {
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const toggleAll = useCallback(() => {
    setChosen(allSelected ? new Set() : new Set(present));
  }, [allSelected, present]);
  const isSelected = useCallback((key: string) => selected.has(key), [selected]);

  return { active, selected, start, stop, toggle, isSelected, toggleAll, allSelected };
}

type Asking = null | "all" | "selected";

/**
 * The controls of a saved list: Select and Clear all, and while choosing, the
 * number chosen, Select all, Remove and Done. Both removals ask first, in
 * place: Remove or Cancel. `noun` counts the items ("episode", "title").
 *
 * On phones the title needs that room, so one button opens a menu with Select
 * and Clear all, choosing has its own bar over the tab bar, and the questions
 * come up as a sheet.
 */
export function SelectionTools({ selection, total, noun, listName, note, onRemove }: {
  selection: Selection;
  total: number;
  noun: string;
  /** The list, as in "Remove all 3 episodes from Watch history?". */
  listName: string;
  /** What else goes with them, said in the question. */
  note?: string;
  onRemove: (keys: string[] | "all") => void;
}) {
  const [asking, setAsking] = useState<Asking>(null);
  const [menuAt, setMenuAt] = useState<ContextMenuPoint | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  const count = selection.selected.size;
  const phone = usePhoneWidth();

  useEffect(() => {
    if (!asking && returning.current) opener.current?.focus();
    returning.current = false;
  }, [asking]);
  // Leaving the list, or emptying it, closes a question about it.
  useEffect(() => {
    if (total === 0) setAsking(null);
  }, [total]);

  const cancel = () => {
    returning.current = true;
    setAsking(null);
  };
  const closeMenu = useCallback(() => setMenuAt(null), []);

  if (total === 0) return null;

  const question = asking === "all"
    ? t("Remove all {items} from {listName}?", { items: countOf(total, noun), listName })
    : t("Remove {items} from {listName}?", { items: countOf(count, noun), listName });
  const confirm = () => {
    onRemove(asking === "all" ? "all" : [...selection.selected]);
    setAsking(null);
    selection.stop();
  };

  if (phone) {
    return (
      <div className="selection-tools">
        {selection.active ? (
          <Button variant="pill" className="is-accent" onClick={selection.stop}>{t("Done")}</Button>
        ) : (
          <button
            ref={opener}
            type="button"
            className="music-pill is-icon selection-more"
            aria-label={t("Options for {listName}", { listName })}
            aria-haspopup="menu"
            aria-expanded={menuAt !== null}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setMenuAt({ x: isRtl() ? box.left : box.right, y: box.bottom + 6 });
            }}
          >
            <Icon name="more" size={18} />
          </button>
        )}
        {menuAt && (
          <ContextMenu
            x={menuAt.x}
            y={menuAt.y}
            label={t("Options for {listName}", { listName })}
            onClose={closeMenu}
            items={[
              { label: t("Select"), icon: "check", onSelect: selection.start },
              { label: t("Clear all"), icon: "delete", destructive: true, onSelect: () => setAsking("all") },
            ]}
          />
        )}
        {selection.active && <SelectionBar selection={selection} noun={noun} removeRef={opener} onRemove={() => setAsking("selected")} />}
        {asking && (
          <ConfirmSheet
            question={question}
            note={note}
            action={asking === "all" ? t("Remove all") : t("Remove")}
            onConfirm={confirm}
            onCancel={cancel}
          />
        )}
      </div>
    );
  }

  if (asking) {
    return (
      <div
        className="selection-tools selection-confirm"
        role="group"
        aria-label={question}
        onKeyDown={(event) => {
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel(); }
        }}
      >
        <span className="selection-question">
          <span>{question}</span>
          {note && <span className="selection-note">{note}</span>}
        </span>
        <Button
          variant="pill"
          className="is-danger"
          autoFocus
          onClick={confirm}
        >
          {asking === "all" ? t("Remove all") : t("Remove")}
        </Button>
        <Button variant="pill" onClick={cancel}>{t("Cancel")}</Button>
      </div>
    );
  }

  if (selection.active) {
    return (
      <div
        className="selection-tools"
        role="group"
        aria-label={t(`Choose ${noun}s to remove`)}
        onKeyDown={(event) => {
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); selection.stop(); }
        }}
      >
        <span className="selection-count" aria-live="polite">{count ? t("{count} selected", { count }) : t(`Choose ${noun}s`)}</span>
        <Button variant="pill" onClick={selection.toggleAll}>
          <Icon name="select-all" size={14} /> {selection.allSelected ? t("Select none") : t("Select all")}
        </Button>
        <button
          ref={opener}
          type="button"
          className="music-pill is-danger"
          disabled={count === 0}
          onClick={() => setAsking("selected")}
        >
          <Icon name="delete" size={14} /> {t("Remove")}
        </button>
        <Button variant="pill" className="is-accent" onClick={selection.stop}>{t("Done")}</Button>
      </div>
    );
  }

  return (
    <div className="selection-tools">
      <Button variant="pill" onClick={selection.start}>
        <Icon name="check" size={14} /> {t("Select")}
      </Button>
      <button ref={opener} type="button" className="music-pill" onClick={() => setAsking("all")}>
        <Icon name="delete" size={14} /> {t("Clear all")}
      </button>
    </div>
  );
}

/** A phone's bar for the chosen items, in the tab bar's place until Done. */
function SelectionBar({ selection, noun, removeRef, onRemove }: {
  selection: Selection;
  noun: string;
  removeRef: RefObject<HTMLButtonElement | null>;
  onRemove: () => void;
}) {
  const count = selection.selected.size;
  const { stop } = selection;
  // Escape, or Android's Back, is Done.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      stop();
    };
    document.addEventListener("keydown", onKeyDown);
    const release = registerBackDismissal(stop, BACK_DISMISSAL_PRIORITY.selection);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      release();
    };
  }, [stop]);
  return createPortal(
    <div className="selection-bar" role="group" aria-label={t(`Choose ${noun}s to remove`)}>
      <button type="button" className="selection-bar-button" onClick={selection.toggleAll}>
        {selection.allSelected ? t("Select none") : t("Select all")}
      </button>
      <span className="selection-count" aria-live="polite">{count ? t("{count} selected", { count }) : t(`Choose ${noun}s`)}</span>
      <button ref={removeRef} type="button" className="selection-bar-button is-danger" disabled={count === 0} onClick={onRemove}>
        {t("Remove")}
      </button>
    </div>,
    // Inside the app, for the tab bar's height and the player's place.
    document.querySelector(".app") ?? document.body,
  );
}

/**
 * Laid over an item while choosing: the whole item chooses it, and a circle in
 * its corner shows whether it is chosen. Its parent must be positioned.
 */
export function SelectOverlay({ selection, itemKey, label }: { selection: Selection; itemKey: string; label: string }) {
  if (!selection.active) return null;
  const checked = selection.isSelected(itemKey);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={t("Select {label}", { label })}
      className={`select-overlay${checked ? " is-checked" : ""}`}
      onClick={(event) => { event.preventDefault(); event.stopPropagation(); selection.toggle(itemKey); }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <span className="select-check" aria-hidden="true">{checked && <Icon name="check" size={14} />}</span>
    </button>
  );
}
