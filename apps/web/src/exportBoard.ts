import type * as Y from "yjs";
import { COL_HEADER, exportNotes, getLayout, listColumns, toMarkdown } from "./meeting";

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const stamp = () => new Date().toISOString().slice(0, 10);

export async function copyMarkdown(doc: Y.Doc, room: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(toMarkdown(doc, room));
    return true;
  } catch {
    return false;
  }
}

export function downloadMarkdown(doc: Y.Doc, room: string) {
  downloadBlob(new Blob([toMarkdown(doc, room)], { type: "text/markdown;charset=utf-8" }), `tablica-${room}-${stamp()}.md`);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > width && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

/** Draws the board from the Y.Doc onto a canvas (no DOM capture, no extra libraries). */
export function downloadPng(doc: Y.Doc, room: string) {
  const scale = 2;
  const notes = exportNotes(doc);
  const columns = getLayout(doc) === "retro" ? listColumns(doc) : [];
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = "15px system-ui, sans-serif";
  const sized = notes.map((n) => {
    const lines = wrap(measure, n.text || " ", 176);
    return { ...n, lines, h: Math.max(150, 44 + lines.length * 20 + (n.votes ? 24 : 0)) };
  });

  const maxX = Math.max(400, ...sized.map((n) => n.x + 200), ...columns.map((c) => c.x + c.w));
  const maxY = Math.max(300, ...sized.map((n) => n.y + n.h), ...columns.map((c) => c.y + Math.min(c.h, Math.max(400, ...sized.filter((n) => n.column === c.id).map((n) => n.y + n.h - c.y + 20)))));
  // Browsers refuse canvases beyond ~16k px per side; anything further away is cropped.
  const W = Math.min(maxX + 40, 8000);
  const H = Math.min(maxY + 40, 8000);
  const canvas = document.createElement("canvas");
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  for (const c of columns) {
    const colH = Math.min(c.h, H - c.y - 20);
    ctx.fillStyle = c.color;
    ctx.beginPath();
    ctx.roundRect(c.x, c.y, c.w, colH, 12);
    ctx.fill();
    ctx.fillStyle = "#1d1d1f";
    ctx.font = "600 17px system-ui, sans-serif";
    ctx.fillText(c.title.toString().trim(), c.x + 14, c.y + COL_HEADER / 2 + 6, c.w - 28);
  }

  for (const n of sized) {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.15)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = n.color;
    ctx.fillRect(n.x, n.y, 200, n.h);
    ctx.restore();
    ctx.fillStyle = "#1d1d1f";
    ctx.font = "15px system-ui, sans-serif";
    n.lines.forEach((line, i) => ctx.fillText(line, n.x + 12, n.y + 32 + i * 20, 176));
    if (n.votes) {
      ctx.fillStyle = "#3e63dd";
      ctx.font = "600 13px system-ui, sans-serif";
      ctx.fillText(`${"●".repeat(Math.min(n.votes, 5))} ${n.votes}`, n.x + 12, n.y + n.h - 12);
    }
  }

  ctx.fillStyle = "#999";
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillText(`Tablica Live · ${room} · ${new Date().toLocaleString("pl-PL")}`, 20, H - 14);
  canvas.toBlob((blob) => blob && downloadBlob(blob, `tablica-${room}-${stamp()}.png`), "image/png");
}
