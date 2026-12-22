// GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here.
import { useCallback, useRef, useState } from "react";

/**
 * Runs an async action at most once at a time: a second click while the first
 * is in flight is ignored (protection against double submission). `pending`
 * drives the disabled state of the button.
 */
export function useSubmitOnce<A extends unknown[], R>(action: (...args: A) => Promise<R>) {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const run = useCallback(
    async (...args: A): Promise<R | undefined> => {
      if (inFlight.current) return undefined;
      inFlight.current = true;
      setPending(true);
      try {
        return await action(...args);
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    },
    [action],
  );
  return { run, pending };
}
