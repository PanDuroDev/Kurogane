import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { countOf } from "../lib/text";
import { Button } from "./Button";
import { Icon } from "./Icon";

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
  const opener = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  const count = selection.selected.size;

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

  if (total === 0) return null;

  if (asking) {
    const question = asking === "all"
      ? `Remove all ${countOf(total, noun)} from ${listName}?`
      : `Remove ${countOf(count, noun)} from ${listName}?`;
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
          onClick={() => {
            onRemove(asking === "all" ? "all" : [...selection.selected]);
            setAsking(null);
            selection.stop();
          }}
        >
          {asking === "all" ? "Remove all" : "Remove"}
        </Button>
        <Button variant="pill" onClick={cancel}>Cancel</Button>
      </div>
    );
  }

  if (selection.active) {
    return (
      <div
        className="selection-tools"
        role="group"
        aria-label={`Choose ${noun}s to remove`}
        onKeyDown={(event) => {
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); selection.stop(); }
        }}
      >
        <span className="selection-count" aria-live="polite">{count ? `${count} selected` : `Choose ${noun}s`}</span>
        <Button variant="pill" onClick={selection.toggleAll}>
          <Icon name="select-all" size={14} /> {selection.allSelected ? "Select none" : "Select all"}
        </Button>
        <button
          ref={opener}
          type="button"
          className="music-pill is-danger"
          disabled={count === 0}
          onClick={() => setAsking("selected")}
        >
          <Icon name="delete" size={14} /> Remove
        </button>
        <Button variant="pill" className="is-accent" onClick={selection.stop}>Done</Button>
      </div>
    );
  }

  return (
    <div className="selection-tools">
      <Button variant="pill" onClick={selection.start}>
        <Icon name="check" size={14} /> Select
      </Button>
      <button ref={opener} type="button" className="music-pill" onClick={() => setAsking("all")}>
        <Icon name="delete" size={14} /> Clear all
      </button>
    </div>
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
      aria-label={`Select ${label}`}
      className={`select-overlay${checked ? " is-checked" : ""}`}
      onClick={(event) => { event.preventDefault(); event.stopPropagation(); selection.toggle(itemKey); }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <span className="select-check" aria-hidden="true">{checked && <Icon name="check" size={14} />}</span>
    </button>
  );
}
