import { useSyncExternalStore } from "react";

/** The widest window that gets the phone layout (App's shellModeFor). */
export const PHONE_MAX_WIDTH = 720;

function subscribe(listener: () => void) {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
}

/** Whether the app is in its phone layout, for controls that differ in kind there. */
export function usePhoneWidth(): boolean {
  return useSyncExternalStore(subscribe, () => window.innerWidth <= PHONE_MAX_WIDTH);
}
