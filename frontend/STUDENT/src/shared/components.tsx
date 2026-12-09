// GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here.
import { useId, useState, type ReactNode } from "react";
import { VsIcon, type VsIconName } from "./icons";
import { useSharedText } from "./text";

/* ------------------------------------------------------------ StatusBadge */

/**
 * green = verified / paid, amber = pending / on hold, red = rejected / flagged,
 * grey = not started, blue = information. The label is always shown; the icon
 * gives a second, non-colour cue.
 */
export type StatusTone = "green" | "amber" | "red" | "grey" | "blue";

const TONE_ICON: Record<StatusTone, VsIconName> = {
  green: "check",
  amber: "clock",
  red: "x",
  grey: "minus",
  blue: "info",
};

export function StatusBadge({ tone, label, icon }: { tone: StatusTone; label: string; icon?: VsIconName }) {
  return (
    <span className={`vs-badge vs-badge-${tone}`}>
      <VsIcon name={icon ?? TONE_ICON[tone]} size={14} />
      <span>{label}</span>
    </span>
  );
}

/* ------------------------------------------------------- ProgressTimeline */

export type TimelineState = "done" | "current" | "pending" | "held" | "returned" | "rejected" | "withdrawn";

export interface TimelineStep {
  key: string;
  label: string;
  state: TimelineState;
  /** e.g. a formatted date */
  meta?: string;
  /** a reason or remark shown under the step (held / returned / rejected) */
  note?: string;
}

const STATE_ICON: Record<TimelineState, VsIconName | null> = {
  done: "check",
  current: null,
  pending: null,
  held: "pause",
  returned: "undo",
  rejected: "x",
  withdrawn: "minus",
};

/** Horizontal on wide screens, vertical on phones. */
export function ProgressTimeline({ steps, label }: { steps: TimelineStep[]; label?: string }) {
  const { st } = useSharedText();
  const stateText: Record<TimelineState, string> = {
    done: st("timeline.done"),
    current: st("timeline.current"),
    pending: st("timeline.pending"),
    held: st("timeline.held"),
    returned: st("timeline.returned"),
    rejected: st("timeline.rejected"),
    withdrawn: st("timeline.withdrawn"),
  };
  return (
    <ol className="vs-timeline" aria-label={label ?? st("timeline.label")}>
      {steps.map((s, i) => {
        const icon = STATE_ICON[s.state];
        return (
          <li
            key={s.key}
            className={`vs-timeline-step is-${s.state}`}
            aria-current={s.state === "current" || s.state === "held" || s.state === "returned" || s.state === "rejected" || s.state === "withdrawn" ? "step" : undefined}
          >
            <span className="vs-timeline-dot" aria-hidden="true">
              {icon ? <VsIcon name={icon} size={16} /> : <span>{i + 1}</span>}
            </span>
            <span className="vs-timeline-text">
              <span className="vs-timeline-label">{s.label}</span>
              <span className="vs-timeline-state">{stateText[s.state]}</span>
              {s.meta && <span className="vs-timeline-meta">{s.meta}</span>}
              {s.note && <span className="vs-timeline-note">{s.note}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------------------------------------------------------------- Stepper */

export function Stepper({
  steps,
  current,
  onSelect,
}: {
  steps: string[];
  /** 0-based */
  current: number;
  /** when given, completed steps can be revisited */
  onSelect?: (index: number) => void;
}) {
  const { st } = useSharedText();
  return (
    <nav className="vs-stepper" aria-label={st("stepper.label")}>
      <p className="vs-stepper-count">{st("stepper.step", { n: current + 1, total: steps.length })}</p>
      <ol>
        {steps.map((label, i) => {
          const state = i < current ? "done" : i === current ? "current" : "pending";
          const inner = (
            <>
              <span className="vs-stepper-num" aria-hidden="true">
                {state === "done" ? <VsIcon name="check" size={16} /> : i + 1}
              </span>
              <span className="vs-stepper-label">{label}</span>
              {state !== "pending" && (
                <span className="vs-sr-only">, {state === "done" ? st("stepper.done") : st("stepper.current")}</span>
              )}
            </>
          );
          return (
            <li key={label} className={`is-${state}`} aria-current={state === "current" ? "step" : undefined}>
              {onSelect && state === "done" ? (
                <button type="button" className="vs-stepper-btn" onClick={() => onSelect(i)}>
                  {inner}
                </button>
              ) : (
                <span className="vs-stepper-btn">{inner}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/* -------------------------------------------------------------- Accordion */

export interface AccordionItem {
  id: string;
  title: string;
  /** shown at the right of the header, e.g. a StatusBadge */
  aside?: ReactNode;
  content: ReactNode;
}

/** One panel open at a time. Headers are real buttons with aria-expanded. */
export function Accordion({
  items,
  defaultOpen,
  headingLevel = 3,
}: {
  items: AccordionItem[];
  defaultOpen?: string | null;
  headingLevel?: 2 | 3 | 4;
}) {
  const [open, setOpen] = useState<string | null>(defaultOpen === undefined ? (items[0]?.id ?? null) : defaultOpen);
  const base = useId();
  const H = `h${headingLevel}` as "h2" | "h3" | "h4";
  return (
    <div className="vs-accordion">
      {items.map((item) => {
        const isOpen = open === item.id;
        const btnId = `${base}-${item.id}-btn`;
        const panelId = `${base}-${item.id}-panel`;
        return (
          <section key={item.id} className={`vs-accordion-item${isOpen ? " is-open" : ""}`}>
            <H className="vs-accordion-heading">
              <button
                type="button"
                id={btnId}
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpen(isOpen ? null : item.id)}
              >
                <span className="vs-accordion-title">{item.title}</span>
                {item.aside && <span className="vs-accordion-aside">{item.aside}</span>}
                <VsIcon name="chevronDown" className="vs-accordion-chevron" />
              </button>
            </H>
            {/* Always rendered so the height can animate; a closed panel is inert
                (out of the tab order and hidden from assistive technology). */}
            <div className="vs-accordion-collapse">
              <div id={panelId} role="region" aria-labelledby={btnId} inert={!isOpen} className="vs-accordion-panel">
                <div className="vs-accordion-inner">{item.content}</div>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------- Loading / Empty / Error */

export function LoadingState({ label }: { label?: string }) {
  const { st } = useSharedText();
  return (
    <div className="vs-state vs-state-loading" role="status" aria-live="polite">
      <span className="vs-spinner" aria-hidden="true" />
      <p>{label ?? st("state.loading")}</p>
    </div>
  );
}

export function EmptyState({
  title,
  text,
  action,
  icon = "file",
}: {
  title?: string;
  text?: string;
  action?: ReactNode;
  icon?: VsIconName;
}) {
  const { st } = useSharedText();
  return (
    <div className="vs-state vs-state-empty">
      <span className="vs-state-icon" aria-hidden="true">
        <VsIcon name={icon} size={28} />
      </span>
      <p className="vs-state-title">{title ?? st("state.emptyTitle")}</p>
      {text && <p>{text}</p>}
      {action && <div className="vs-state-action">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title,
  text,
  reference,
  onRetry,
}: {
  title?: string;
  text?: string;
  /** a support reference, e.g. the request id */
  reference?: string | null;
  onRetry?: () => void;
}) {
  const { st } = useSharedText();
  return (
    <div className="vs-state vs-state-error" role="alert">
      <span className="vs-state-icon" aria-hidden="true">
        <VsIcon name="alert" size={28} />
      </span>
      <p className="vs-state-title">{title ?? st("state.errorTitle")}</p>
      <p>{text ?? st("state.errorText")}</p>
      {reference && <p className="vs-state-ref">{st("state.reference", { id: reference })}</p>}
      {onRetry && (
        <div className="vs-state-action">
          <button type="button" className="vs-btn vs-btn-secondary" onClick={onRetry}>
            {st("state.retry")}
          </button>
        </div>
      )}
    </div>
  );
}

/** A success message in the same family (e.g. after an action). */
export function SuccessState({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="vs-state vs-state-success" role="status">
      <span className="vs-state-icon" aria-hidden="true">
        <VsIcon name="check" size={28} />
      </span>
      <p className="vs-state-title">{title}</p>
      {text && <p>{text}</p>}
      {action && <div className="vs-state-action">{action}</div>}
    </div>
  );
}

/* --------------------------------------------------------- Notice, heading */

export function Notice({
  tone = "blue",
  title,
  children,
}: {
  tone?: StatusTone;
  title: string;
  children?: ReactNode;
}) {
  const icon: VsIconName = tone === "red" ? "alert" : tone === "amber" ? "clock" : tone === "green" ? "check" : "info";
  return (
    <div className={`vs-notice vs-notice-${tone}`} role={tone === "red" ? "alert" : undefined}>
      <VsIcon name={icon} />
      <div>
        <p className="vs-notice-title">{title}</p>
        {children && <div className="vs-notice-body">{children}</div>}
      </div>
    </div>
  );
}

export function PageHeading({
  title,
  lead,
  actions,
  eyebrow,
}: {
  title: string;
  lead?: string;
  actions?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="vs-page-heading">
      <div>
        {eyebrow && <p className="vs-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {lead && <p className="vs-lead">{lead}</p>}
      </div>
      {actions && <div className="vs-page-actions">{actions}</div>}
    </div>
  );
}
