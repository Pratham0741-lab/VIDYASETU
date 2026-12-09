// GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useSharedText } from "./text";

/**
 * A confirmation step for every state-changing action. Uses the native modal
 * <dialog> (focus moves in and is kept inside; Escape cancels). With
 * `reason`, a reason must be typed before the action can be confirmed. While
 * `onConfirm` runs the buttons are disabled, so the action cannot be sent
 * twice; an error it throws is shown in the dialog.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  tone = "primary",
  reason,
  onConfirm,
  onCancel,
  errorText,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  tone?: "primary" | "danger";
  /** require a written reason of at least `minLength` characters */
  reason?: { label?: string; minLength?: number };
  onConfirm: (reason: string) => Promise<void> | void;
  onCancel: () => void;
  /** turns an error thrown by onConfirm into text */
  errorText?: (error: unknown) => string;
}) {
  const { st } = useSharedText();
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = useId();
  const min = reason?.minLength ?? 10;
  const tooShort = !!reason && text.trim().length < min;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setText("");
      setTouched(false);
      setError(null);
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  const confirm = async () => {
    setTouched(true);
    if (pending || tooShort) return;
    setPending(true);
    setError(null);
    try {
      await onConfirm(text.trim());
    } catch (e) {
      setError(errorText ? errorText(e) : st("state.errorTitle"));
    } finally {
      setPending(false);
    }
  };

  return (
    <dialog
      ref={ref}
      className="vs-dialog"
      aria-labelledby={`${ids}-title`}
      aria-describedby={children ? `${ids}-body` : undefined}
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) onCancel();
      }}
    >
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          void confirm();
        }}
      >
        <h2 id={`${ids}-title`} className="vs-dialog-title">
          {title}
        </h2>
        {children && (
          <div id={`${ids}-body`} className="vs-dialog-body">
            {children}
          </div>
        )}
        {reason && (
          <div className="vs-field">
            <label htmlFor={`${ids}-reason`}>
              {reason.label ?? st("dialog.reason")} <span aria-hidden="true">*</span>
            </label>
            <textarea
              id={`${ids}-reason`}
              value={text}
              rows={3}
              required
              aria-required="true"
              aria-invalid={touched && tooShort}
              aria-describedby={`${ids}-hint`}
              onChange={(e) => setText(e.target.value)}
              onBlur={() => setTouched(true)}
              disabled={pending}
            />
            <p id={`${ids}-hint`} className={`vs-field-hint${touched && tooShort ? " is-error" : ""}`}>
              {touched && tooShort ? st("dialog.reasonShort", { n: min }) : st("dialog.reasonHint", { n: min })}
            </p>
          </div>
        )}
        {error && (
          <p className="vs-dialog-error" role="alert">
            {error}
          </p>
        )}
        <div className="vs-dialog-actions">
          <button type="button" className="vs-btn vs-btn-secondary" onClick={onCancel} disabled={pending}>
            {st("dialog.cancel")}
          </button>
          <button
            type="submit"
            className={`vs-btn ${tone === "danger" ? "vs-btn-danger" : "vs-btn-primary"}`}
            disabled={pending}
            aria-disabled={tooShort || undefined}
          >
            {pending ? st("dialog.working") : confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
