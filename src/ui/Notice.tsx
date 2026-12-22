import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/**
 * A message inside a page that still has the rest of its content: a part that
 * could not be loaded, or what an action did. A whole page with nothing to
 * show uses `EmptyState`; something said over the page uses `notify`.
 */
export function Notice({ tone = "warning", icon = tone === "info" ? "check" : "warning", title, role = tone === "error" ? "alert" : "status", children, action }: {
  tone?: "warning" | "error" | "info";
  icon?: IconName;
  title: ReactNode;
  role?: "alert" | "status";
  /** What it means or what to do about it. */
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="inline-notice" data-tone={tone} role={role}>
      <span className="notice-mark" aria-hidden="true"><Icon name={icon} size={18} /></span>
      <div className="notice-copy">
        <strong>{title}</strong>
        {children && <span>{children}</span>}
      </div>
      {action}
    </div>
  );
}
