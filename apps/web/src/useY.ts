import { useEffect, useState } from "react";
import type * as Y from "yjs";

/**
 * Wartość wyliczona z dokumentu Yjs, odświeżana przy każdej zmianie
 * wskazanych typów (observeDeep). `read` musi zależeć tylko od dokumentu.
 */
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
