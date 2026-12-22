import { useSyncExternalStore } from "react";

/** A short message over the page, for something that failed away from where the person is looking. */
export type Toast = {
  /** The same id replaces the message that is already up. */
  id: string;
  title: string;
  text?: string;
  /** Stays until it is dismissed. */
  stays?: boolean;
};

const SHOWN_MS = 7000;

let toasts: readonly Toast[] = [];
const timers = new Map<string, number>();
const listeners = new Set<() => void>();

function set(next: readonly Toast[]) {
  toasts = next;
  for (const listener of listeners) listener();
}

export function dismissToast(id: string) {
  window.clearTimeout(timers.get(id));
  timers.delete(id);
  set(toasts.filter((toast) => toast.id !== id));
}

export function notify(toast: Toast) {
  window.clearTimeout(timers.get(toast.id));
  if (!toast.stays) timers.set(toast.id, window.setTimeout(() => dismissToast(toast.id), SHOWN_MS));
  set([...toasts.filter(({ id }) => id !== toast.id), toast]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useToasts = () => useSyncExternalStore(subscribe, () => toasts);
