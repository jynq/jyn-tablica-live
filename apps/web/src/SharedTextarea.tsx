import { useEffect, useRef, useState, type ChangeEvent } from "react";
import * as Y from "yjs";

/**
 * Prosty binding <textarea> ↔ Y.Text. Lokalną zmianę zamieniamy na
 * minimalną różnicę (wspólny prefiks/sufiks), żeby równoległe edycje
 * z innych kart łączyły się poprawnie, a kursor nie skakał.
 */
type Props = {
  text: Y.Text;
  origin?: unknown;
  className?: string;
  placeholder?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  autoFocus?: boolean;
  readOnly?: boolean;
};

export function SharedTextarea({ text, origin = null, className = "board", placeholder = "Napisz coś…", onFocus, onBlur, autoFocus, readOnly }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(() => text.toString());

  useEffect(() => {
    setValue(text.toString());
    const observer = (event: Y.YTextEvent, tx: Y.Transaction) => {
      const el = ref.current;
      const next = text.toString();
      if (tx.local || !el) {
        setValue(next);
        return;
      }
      // Przesuń zaznaczenie zgodnie z cudzą zmianą.
      let start = el.selectionStart;
      let end = el.selectionEnd;
      let index = 0;
      for (const op of event.delta) {
        if (op.retain) index += op.retain;
        else if (typeof op.insert === "string") {
          const len = op.insert.length;
          if (index <= start) start += len;
          if (index < end) end += len;
          index += len;
        } else if (op.delete) {
          const d = op.delete;
          if (index < start) start = Math.max(index, start - d);
          if (index < end) end = Math.max(index, end - d);
        }
      }
      setValue(next);
      requestAnimationFrame(() => el.setSelectionRange(start, end));
    };
    text.observe(observer);
    return () => text.unobserve(observer);
  }, [text]);

  const onChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value;
    const prev = text.toString();
    let start = 0;
    while (start < prev.length && start < next.length && prev[start] === next[start]) start++;
    let endPrev = prev.length;
    let endNext = next.length;
    while (endPrev > start && endNext > start && prev[endPrev - 1] === next[endNext - 1]) {
      endPrev--;
      endNext--;
    }
    text.doc!.transact(() => {
      if (endPrev > start) text.delete(start, endPrev - start);
      if (endNext > start) text.insert(start, next.slice(start, endNext));
    }, origin);
  };

  return (
    <textarea
      ref={ref}
      className={className}
      data-testid="note-text"
      value={value}
      onChange={onChange}
      onFocus={onFocus}
      onBlur={onBlur}
      autoFocus={autoFocus}
      readOnly={readOnly}
      rows={className === "column-title" ? 1 : undefined}
      onKeyDown={className === "column-title" ? (e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } } : undefined}
      placeholder={placeholder}
      spellCheck={false}
    />
  );
}
