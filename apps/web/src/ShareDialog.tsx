import { useEffect, useMemo, useRef, useState } from "react";
import { encode } from "uqr";
import { useText } from "./language";
import { DEMO_PASSWORD, DEMO_ROOM, roomUrl } from "./room";

function QrCode({ text }: { text: string }) {
  const { share } = useText();
  const { size, path } = useMemo(() => {
    const qr = encode(text, { ecc: "M", border: 2 });
    let d = "";
    qr.data.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x} ${y}h1v1h-1z`; }));
    return { size: qr.size, path: d };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={share.qr(text)} shapeRendering="crispEdges" data-testid="qr">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#1d1d1f" />
    </svg>
  );
}

export function ShareDialog({ room, open, onClose }: { room: string; open: boolean; onClose: () => void }) {
  const { share } = useText();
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
      window.prompt(share.copyManually, url);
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
      <h2>{share.title}</h2>
      <p className="muted">{share.hint}</p>
      {open && <QrCode text={url} />}
      <div className="share-link">
        <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={share.link} data-testid="share-url" />
        <button type="button" className="btn" onClick={copy}>{copied ? share.copied : share.copy}</button>
      </div>
      {room === DEMO_ROOM ? (
        <p>{share.demoPassword} <code>{DEMO_PASSWORD}</code></p>
      ) : (
        <p className="muted">{share.protected}</p>
      )}
      {isLocal && (
        <p className="warn">{share.localhost}</p>
      )}
      <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>{share.close}</button>
    </dialog>
  );
}
