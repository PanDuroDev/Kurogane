import { useLayoutEffect, useRef } from "react";

export type ChipGroup<T extends string> = {
  /** Said by screen readers, and shown where there is room, when there is more than one group. */
  name: string;
  options: ReadonlyArray<{ value: T; label: string }>;
};

/** One choice out of a few, all in sight: a row of capsules that scrolls sideways when it doesn't fit. */
export function Chips<T extends string>({ label, groups, value, onChange }: {
  label: string;
  groups: ReadonlyArray<ChipGroup<T>>;
  value: T;
  onChange: (value: T) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  // The choice made earlier may be past the edge of the row.
  useLayoutEffect(() => {
    const chosen = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row.current || !chosen) return;
    const box = row.current.getBoundingClientRect();
    const chip = chosen.getBoundingClientRect();
    if (chip.left < box.left || chip.right > box.right) {
      row.current.scrollLeft += chip.left - box.left - (box.width - chip.width) / 2;
    }
  }, [value, groups.length]);

  return (
    <div className="chips" role="group" aria-label={label} ref={row}>
      {groups.map((group) => (
        <div className="chips-group" key={group.name} role={groups.length > 1 ? "group" : undefined} aria-label={groups.length > 1 ? group.name : undefined}>
          {groups.length > 1 && <span className="chips-name" aria-hidden="true">{group.name}</span>}
          {group.options.map((option) => (
            <button key={option.value} className="chip" type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
              {option.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
