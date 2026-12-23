/**
 * Pokój bierzemy z adresu <base>r/:id; bez niego trafiamy do pokoju "demo".
 * Na GitHub Pages <base> to /jyn-tablica-live/, lokalnie /.
 */
export function roomFromPath(pathname: string, base: string = import.meta.env.BASE_URL): string {
  const path = pathname.startsWith(base) ? `/${pathname.slice(base.length)}` : pathname;
  const match = path.match(/^\/r\/([A-Za-z0-9_-]{1,64})\/?$/);
  return match ? match[1] : "demo";
}
