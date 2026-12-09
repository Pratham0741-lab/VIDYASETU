// GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here.
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { VsIcon } from "./icons";
import { useSharedText } from "./text";

type ToastTone = "green" | "amber" | "red" | "blue";
interface ToastItem {
  id: number;
  tone: ToastTone;
  text: string;
  /** set while it fades out, before it is removed */
  leaving?: boolean;
}
interface ToastApi {
  show: (text: string, tone?: ToastTone) => void;
}

const LEAVE_MS = 220;

const ToastContext = createContext<ToastApi>({ show: () => undefined });

/**
 * Short messages after an action ("Saved as draft"). Announced politely by a
 * live region; errors are announced assertively. Each closes itself after 6 s
 * or with its Dismiss button.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { st } = useSharedText();
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  // Leave the way it came (fade + slide down), then remove.
  const dismiss = useCallback((id: number) => {
    setItems((all) => all.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    window.setTimeout(() => setItems((all) => all.filter((t) => t.id !== id)), LEAVE_MS);
  }, []);
  const show = useCallback(
    (text: string, tone: ToastTone = "green") => {
      const id = next.current++;
      setItems((all) => [...all.slice(-2), { id, tone, text }]);
      window.setTimeout(() => dismiss(id), 6000);
    },
    [dismiss],
  );
  const api = useMemo(() => ({ show }), [show]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="vs-toasts" role="region" aria-label={st("toast.region")}>
        <div aria-live="polite" role="status">
          {items
            .filter((t) => t.tone !== "red")
            .map((t) => (
              <Toast key={t.id} item={t} onClose={() => dismiss(t.id)} closeLabel={st("toast.close")} />
            ))}
        </div>
        <div aria-live="assertive" role="alert">
          {items
            .filter((t) => t.tone === "red")
            .map((t) => (
              <Toast key={t.id} item={t} onClose={() => dismiss(t.id)} closeLabel={st("toast.close")} />
            ))}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

function Toast({ item, onClose, closeLabel }: { item: ToastItem; onClose: () => void; closeLabel: string }) {
  return (
    <div className={`vs-toast vs-toast-${item.tone}${item.leaving ? " is-leaving" : ""}`}>
      <VsIcon name={item.tone === "red" ? "alert" : item.tone === "amber" ? "clock" : item.tone === "blue" ? "info" : "check"} />
      <p>{item.text}</p>
      <button type="button" className="vs-icon-btn" onClick={onClose} aria-label={closeLabel}>
        <VsIcon name="x" size={16} />
      </button>
    </div>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext);
}
