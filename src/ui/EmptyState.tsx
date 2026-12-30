import type { ReactNode } from "react";
import { Button } from "./Button";
import { Icon, type IconName } from "./Icon";
import { t } from "../lib/i18n";

/**
 * What a page or section shows instead of its content: nothing here yet,
 * nothing found, or something went wrong (`error`).
 */
export function EmptyState({ icon, title, level = 2, error = false, compact = false, role = error ? "alert" : "status", className = "", children, actions }: {
  icon?: IconName;
  title: string;
  /** The heading's level: 1 when this is the whole page. */
  level?: 1 | 2 | 3;
  error?: boolean;
  /** The smaller one, inside a section. */
  compact?: boolean;
  role?: "alert" | "status" | null;
  className?: string;
  /** What it means or what to do about it. */
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const Heading = `h${level}` as const;
  return (
    <div
      className={["empty-state", error && "state-error", compact && "compact", className].filter(Boolean).join(" ")}
      role={role ?? undefined}
    >
      {icon && <span className="empty-state-mark" aria-hidden="true"><Icon name={icon} size={28} /></span>}
      <Heading>{title}</Heading>
      {children && <p>{children}</p>}
      {actions && <div className="empty-state-actions">{actions}</div>}
    </div>
  );
}

/** Content that could not be loaded, with a way to ask again. Without a connection it says so instead. */
export function ErrorState({ title = t("Unable to load this content"), message, onRetry }: { title?: string; message: string; onRetry?: () => void }) {
  const offline = navigator.onLine === false;
  return (
    <EmptyState
      error
      icon={offline ? "offline" : "warning"}
      title={offline ? t("You're offline") : title}
      actions={onRetry && <Button variant="primary" className="retry-button" onClick={onRetry}>{t("Try again")}</Button>}
    >
      {offline ? t("Connect to the internet, then try again.") : message}
    </EmptyState>
  );
}

/** The way out of an empty list of anime. */
export function BrowseButton({ onClick }: { onClick: () => void }) {
  return <Button variant="primary" onClick={onClick}>{t("Browse anime")}</Button>;
}
