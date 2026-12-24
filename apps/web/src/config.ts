/** Host Workera, gdy strona stoi gdzie indziej (GitHub Pages); domyślnie własny host. */
const REMOTE_HOST: string | undefined = import.meta.env.VITE_SYNC_HOST || undefined;

export const SYNC_HOST = REMOTE_HOST ?? window.location.host;

/** Początek adresów /api: pusty na własnym hoście, inaczej pełny adres Workera. */
export const API_ORIGIN = REMOTE_HOST
  ? `${REMOTE_HOST.startsWith("localhost:") ? "http" : "https"}://${REMOTE_HOST}`
  : "";
