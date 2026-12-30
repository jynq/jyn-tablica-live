import { useSyncExternalStore } from "react";
import { detectLanguage, isLanguage, messages, type Language } from "./i18n";

const KEY = "tablica-live:language";
const listeners = new Set<() => void>();

function initial(): Language {
  try {
    const saved = localStorage.getItem(KEY);
    if (isLanguage(saved)) return saved;
  } catch {
    /* storage blocked */
  }
  return detectLanguage(navigator.languages);
}

let current = initial();
document.documentElement.lang = current;

export const getLanguage = () => current;
export const getText = () => messages[current];

export function setLanguage(next: Language) {
  current = next;
  document.documentElement.lang = next;
  listeners.forEach((fn) => fn());
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage blocked; the choice lasts until reload */
  }
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const useLanguage = () => useSyncExternalStore(subscribe, getLanguage);
export const useText = () => messages[useLanguage()];
