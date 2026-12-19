/** Pokój bierzemy z adresu /r/:id; bez niego trafiamy do pokoju "demo". */
export function roomFromPath(pathname: string): string {
  const match = pathname.match(/^\/r\/([A-Za-z0-9_-]{1,64})\/?$/);
  return match ? match[1] : "demo";
}
