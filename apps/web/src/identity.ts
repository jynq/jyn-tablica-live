/** Losowe imię i kolor użytkownika, pamiętane w localStorage. */
export type User = { name: string; color: string };

const ADJ = ["Szybki", "Cichy", "Wesoły", "Sprytny", "Dzielny", "Śpiący", "Bystry", "Zwinny", "Rudy", "Mądry"];
const ANIMALS = ["Lis", "Jeż", "Bóbr", "Wilk", "Żubr", "Kot", "Borsuk", "Puchacz", "Dzik", "Rys"];
export const USER_COLORS = ["#e5484d", "#f76b15", "#e2a400", "#30a46c", "#12a594", "#0090ff", "#3e63dd", "#8e4ec6", "#d6409f"];

const KEY = "tablica-live:user";
const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

export function loadUser(): User {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (saved && typeof saved.name === "string" && typeof saved.color === "string") return saved;
  } catch {
    /* uszkodzony wpis — losujemy od nowa */
  }
  const user = { name: `${pick(ADJ)} ${pick(ANIMALS)}`, color: pick(USER_COLORS) };
  localStorage.setItem(KEY, JSON.stringify(user));
  return user;
}

export function saveUser(user: User) {
  localStorage.setItem(KEY, JSON.stringify(user));
}

/** Stały identyfikator uczestnika (do głosów): losowy, w localStorage tej przeglądarki. */
export function getParticipantId(): string {
  const key = "tablica-live:participant";
  let id = localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(key, id);
  }
  return id;
}
