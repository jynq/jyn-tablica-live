import { useSyncExternalStore } from "react";
import { revealTheme } from "./revealTheme";

export type Theme = "dark" | "light";

const KEY = "tablica-live:theme";
const listeners = new Set<() => void>();

const read = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", `only ${theme}`);
  listeners.forEach((fn) => fn());
}

export function setTheme(theme: Theme, origin: Element) {
  revealTheme(origin, () => apply(theme));
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* storage blocked; the choice lasts until reload */
  }
}

window.addEventListener("storage", (e) => {
  if (e.key === KEY) apply(e.newValue === "light" ? "light" : "dark");
});

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const useTheme = () => useSyncExternalStore(subscribe, read);
