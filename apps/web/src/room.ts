/** Must match ROOM_ID in the Worker. */
export const ROOM_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const DEMO_ROOM = "demo";
export const DEMO_PASSWORD = "tablica-demo";

export function roomFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/r\/([^/]+)\/?$/);
  if (!match) return null;
  const id = decodeURIComponent(match[1]).toLowerCase();
  return ROOM_ID.test(id) ? id : null;
}

/** Accepts a full link, a /r/:id path or a bare room name. */
export function roomFromInput(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  try {
    const fromUrl = roomFromPath(new URL(s, window.location.origin).pathname);
    if (fromUrl) return fromUrl;
  } catch {
    /* not a URL, try it as a name */
  }
  const id = s.toLowerCase();
  return ROOM_ID.test(id) ? id : null;
}

export const roomUrl = (room: string) => `${window.location.origin}/r/${room}`;
