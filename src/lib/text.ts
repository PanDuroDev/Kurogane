import { said } from "./i18n.ts";

/** An error's own message as it was written, for code that reads it or keeps it. */
export function rawErrorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

/** What went wrong, in the interface's language: the error's own message, else `fallback`, else the thing itself. */
export function errorText(reason: unknown, fallback?: string): string {
  return said(reason instanceof Error ? reason.message : fallback ?? String(reason));
}
