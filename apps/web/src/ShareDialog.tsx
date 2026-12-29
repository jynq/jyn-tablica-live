import { useEffect, useMemo, useRef, useState } from "react";
import { encode } from "uqr";
import { DEMO_PASSWORD, DEMO_ROOM, roomUrl } from "./room";

/** QR code as a single SVG path, one 1×1 square per dark module. */
function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const qr = encode(text, { ecc: "M", border: 2 });
    let d = "";
    qr.data.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x} ${y}h1v1h-1z`; }));
    return { size: qr.size, path: d };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Kod QR: ${text}`} shapeRendering="crispEdges" data-testid="qr">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#1d1d1f" />
    </svg>
  );
}

export function ShareDialog({ room, open, onClose }: { room: string; open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  const url = roomUrl(room);
  const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Skopiuj link:", url);
    }
  };

  return (
    <dialog
      ref={ref}
      className="share"
      onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      data-testid="share-dialog"
    >
      <h2>Udostępnij pokój</h2>
      <p className="muted">Zeskanuj telefonem albo wyślij link.</p>
      {open && <QrCode text={url} />}
      <div className="share-link">
        <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Link do pokoju" data-testid="share-url" />
        <button type="button" className="btn" onClick={copy}>{copied ? "Skopiowano ✓" : "Kopiuj"}</button>
      </div>
      {room === DEMO_ROOM ? (
        <p>Hasło do demo: <code>{DEMO_PASSWORD}</code></p>
      ) : (
        <p className="muted">Pokój jest chroniony hasłem: przekaż je osobie, której wysyłasz link.</p>
      )}
      {isLocal && (
        <p className="warn">
          To adres <code>localhost</code>, więc telefon go nie otworzy. Kod zadziała po wdrożeniu aplikacji.
        </p>
      )}
      <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>Zamknij</button>
    </dialog>
  );
}
