import { useSyncExternalStore } from "react";

export type Theme = "dark" | "light";

const KEY = "tablica-live:theme";
const listeners = new Set<() => void>();

// index.html sets data-theme from localStorage before first paint, so the attribute is the source of truth.
const read = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", `only ${theme}`);
  listeners.forEach((fn) => fn());
}

export function setTheme(theme: Theme) {
  apply(theme);
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* storage blocked; the choice lasts until reload */
  }
}

// Other tabs of the same browser follow the change.
window.addEventListener("storage", (e) => {
  if (e.key === KEY) apply(e.newValue === "light" ? "light" : "dark");
});

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const useTheme = () => useSyncExternalStore(subscribe, read);
