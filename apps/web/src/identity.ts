import { getText } from "./language";

export type User = { name: string; color: string };

export const USER_COLORS = ["#e5484d", "#f76b15", "#e2a400", "#30a46c", "#12a594", "#0090ff", "#3e63dd", "#8e4ec6", "#d6409f"];

const KEY = "tablica-live:user";
const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

export function loadUser(): User {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (saved && typeof saved.name === "string" && typeof saved.color === "string") return saved;
  } catch {
    /* corrupted entry, pick a new one */
  }
  const { adjectives, animals } = getText().names;
  const user = { name: `${pick(adjectives)} ${pick(animals)}`, color: pick(USER_COLORS) };
  localStorage.setItem(KEY, JSON.stringify(user));
  return user;
}

export function saveUser(user: User) {
  localStorage.setItem(KEY, JSON.stringify(user));
}

export function getParticipantId(): string {
  const key = "tablica-live:participant";
  let id = localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(key, id);
  }
  return id;
}
