import { useEffect, useRef, useState, type ChangeEvent } from "react";
import * as Y from "yjs";

type Props = {
  text: Y.Text;
  origin?: unknown;
  className: string;
  placeholder?: string;
  /** Enter blurs instead of inserting a newline. */
  singleLine?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  autoFocus?: boolean;
  readOnly?: boolean;
};

/**
 * Binds a textarea to a Y.Text. Local edits become a minimal diff (common prefix and suffix)
 * so concurrent edits merge cleanly, and remote edits shift the local selection.
 */
export function SharedTextarea({ text, origin = null, className, placeholder, singleLine, onFocus, onBlur, autoFocus, readOnly }: Props) {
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
      rows={singleLine ? 1 : undefined}
      onKeyDown={singleLine ? (e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } } : undefined}
      placeholder={placeholder}
      spellCheck={false}
    />
  );
}
