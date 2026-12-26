import { useEffect, useState } from "react";
import type * as Y from "yjs";

/** Value derived from Yjs types, recomputed on any deep change; `read` must depend only on the document. */
export function useYValue<T>(types: Y.AbstractType<any>[], read: () => T): T {
  const [value, setValue] = useState(read);
  useEffect(() => {
    const update = () => setValue(read());
    update();
    for (const t of types) t.observeDeep(update);
    return () => {
      for (const t of types) t.unobserveDeep(update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, types);
  return value;
}
