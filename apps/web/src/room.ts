/** Ta sama reguła co w Workerze: małe litery, cyfry i myślniki, 1–40 znaków. */
export const ROOM_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const DEMO_ROOM = "demo";
export const DEMO_PASSWORD = "tablica-demo";

/** Adres strony głównej: / lokalnie, /jyn-tablica-live/ na GitHub Pages. */
export const HOME_PATH = import.meta.env.BASE_URL;
export const roomPath = (room: string) => `${HOME_PATH}r/${room}`;

/** Pokój z adresu <strona główna>r/:id albo null dla strony głównej (i nieprawidłowych adresów). */
export function roomFromPath(pathname: string): string | null {
  const path = pathname.startsWith(HOME_PATH) ? `/${pathname.slice(HOME_PATH.length)}` : pathname;
  const match = path.match(/^\/r\/([^/]+)\/?$/);
  if (!match) return null;
  const id = decodeURIComponent(match[1]).toLowerCase();
  return ROOM_ID.test(id) ? id : null;
}

/** Z linku (pełnego albo /r/nazwa) albo samej nazwy wyciąga nazwę pokoju. */
export function roomFromInput(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  try {
    const fromUrl = roomFromPath(new URL(s, window.location.origin).pathname);
    if (fromUrl) return fromUrl;
  } catch {
    /* to nie link — sprawdzamy jako nazwę */
  }
  const id = s.toLowerCase();
  return ROOM_ID.test(id) ? id : null;
}

export const roomUrl = (room: string) => `${window.location.origin}${roomPath(room)}`;
