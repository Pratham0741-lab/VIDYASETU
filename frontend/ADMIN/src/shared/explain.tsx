// GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here.
import { useId, useState, type ReactNode } from "react";
import { VsIcon } from "./icons";
import { useSharedText } from "./text";

/*
 * Explainability: plain-language help that sits beside the work.
 *   PageGuide  - "What this page is for": purpose, what you can do, what happens next.
 *   HelpTip    - an (i) button beside a term; shows a one-line meaning. Inline
 *                (allowed inside a paragraph); Escape or leaving closes it.
 *   WhyLine    - one sentence saying why a status is shown or a button is off.
 *   StepGuide  - "Step 2 of 5: title" and what to check before going on.
 * The text itself comes from each portal's i18n; only the frame labels live here.
 */

export function PageGuide({
  purpose,
  canDo,
  next,
  open = true,
}: {
  purpose: ReactNode;
  canDo?: ReactNode[];
  next?: ReactNode;
  open?: boolean;
}) {
  const { st } = useSharedText();
  return (
    <details className="vs-guide" open={open}>
      <summary>
        <VsIcon name="help" />
        <span>{st("guide.title")}</span>
        <VsIcon name="chevronDown" className="vs-guide-chevron" />
      </summary>
      <div className="vs-guide-body">
        <p className="vs-guide-purpose">{purpose}</p>
        {canDo && canDo.length > 0 && (
          <div>
            <p className="vs-guide-label">{st("guide.canDo")}</p>
            <ul>
              {canDo.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </div>
        )}
        {next && (
          <div>
            <p className="vs-guide-label">{st("guide.next")}</p>
            <p>{next}</p>
          </div>
        )}
      </div>
    </details>
  );
}

export function HelpTip({ term, children }: { term: string; children: ReactNode }) {
  const { st } = useSharedText();
  const [open, setOpen] = useState(false);
  const id = useId();
  const label = st("tip.label", { term });
  return (
    <span
      className="vs-tip"
      onKeyDown={(e) => e.key === "Escape" && open && (e.stopPropagation(), setOpen(false))}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOpen(false)}
    >
      <button type="button" className="vs-tip-btn" aria-expanded={open} aria-controls={id} aria-label={label} title={label} onClick={() => setOpen((o) => !o)}>
        <VsIcon name="info" size={16} />
      </button>
      <span id={id} className="vs-tip-body" role="note" hidden={!open}>
        <strong>{term}:</strong> {children}
      </span>
    </span>
  );
}

export function WhyLine({ children, tone = "grey" }: { children: ReactNode; tone?: "grey" | "amber" | "red" }) {
  const { st } = useSharedText();
  return (
    <p className={`vs-why vs-why-${tone}`}>
      <VsIcon name="info" size={16} />
      <span>
        <strong>{st("why.label")}</strong> {children}
      </span>
    </p>
  );
}

export function StepGuide({
  step,
  total,
  title,
  text,
  checks,
}: {
  step: number;
  total: number;
  title: string;
  text?: ReactNode;
  checks?: ReactNode[];
}) {
  const { st } = useSharedText();
  return (
    <div className="vs-stepguide">
      <p className="vs-stepguide-head">
        <span className="vs-stepguide-num">{st("stepGuide.step", { n: step, total })}</span>
        <span className="vs-stepguide-title">{title}</span>
      </p>
      {text && <p className="vs-stepguide-text">{text}</p>}
      {checks && checks.length > 0 && (
        <>
          <p className="vs-guide-label">{st("stepGuide.check")}</p>
          <ul className="vs-stepguide-checks">
            {checks.map((c, i) => (
              <li key={i}>
                <VsIcon name="check" size={16} />
                <span>{c}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
