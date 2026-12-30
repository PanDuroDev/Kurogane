import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { exits } from "../lib/motion";
import { BACK_DISMISSAL_PRIORITY, registerBackDismissal } from "../lib/navigation-history";
import { keepTabInside } from "./focus";
import { t } from "../lib/i18n";

/**
 * A phone's question before something is removed: a sheet at the bottom of the
 * screen with the question, the action in red and Cancel under it. Escape,
 * Android's Back and a press outside it all cancel.
 */
export function ConfirmSheet({ question, note, action, onConfirm, onCancel }: {
  question: string;
  note?: string;
  /** The red button's words. */
  action: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const id = useId();
  const sheet = useRef<HTMLDivElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;

  useEffect(() => {
    // The harmless answer first: Enter alone never removes anything.
    cancelButton.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancel.current();
        return;
      }
      keepTabInside(event, sheet.current);
    };
    window.addEventListener("keydown", onKeyDown, true);
    const release = registerBackDismissal(() => cancel.current(), BACK_DISMISSAL_PRIORITY.menu);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      release();
    };
  }, []);

  return createPortal(
    <div
      ref={exits.fade}
      className="confirm-layer"
      onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget) onCancel(); }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        ref={sheet}
        className="confirm-sheet"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-question`}
        aria-describedby={note ? `${id}-note` : undefined}
      >
        <div className="confirm-sheet-card">
          <div className="confirm-sheet-text">
            <p id={`${id}-question`} className="confirm-sheet-question">{question}</p>
            {note && <p id={`${id}-note`} className="confirm-sheet-note">{note}</p>}
          </div>
          <button type="button" className="confirm-sheet-action" onClick={onConfirm}>{action}</button>
        </div>
        <button ref={cancelButton} type="button" className="confirm-sheet-cancel" onClick={onCancel}>{t("Cancel")}</button>
      </div>
    </div>,
    document.body,
  );
}
