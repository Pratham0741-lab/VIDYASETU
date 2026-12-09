import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { Grievance } from "../../api/responses";
import { useI18n } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import { ConfirmDialog, EmptyState, ErrorState, HelpTip, LoadingState, Notice, PageGuide, PageHeading, StatusBadge, WhyLine, type StatusTone } from "../../shared";
import { daysUntil } from "../officer/common";

const FILTERS = ["OPEN", "IN_PROGRESS", "RESOLVED", "REJECTED", "ALL"] as const;
type Filter = (typeof FILTERS)[number];
const TONE: Record<string, StatusTone> = { OPEN: "amber", IN_PROGRESS: "blue", RESOLVED: "green", REJECTED: "grey" };

/**
 * Grievances raised by applicants in the officer's area: start looking into
 * one, then reply and close it (resolved or not upheld). The reply is sent to
 * the applicant; both steps are recorded in the audit log.
 */
export default function GrievancesScreen() {
  const i18n = useI18n();
  const { t, tk, formatDate } = i18n;
  const [params, setParams] = useSearchParams();
  const filter: Filter = (FILTERS as readonly string[]).includes(params.get("status") ?? "") ? (params.get("status") as Filter) : "OPEN";
  const [items, setItems] = useState<Grievance[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  const [act, setAct] = useState<{ kind: "start" | "close"; g: Grievance } | null>(null);
  const [outcome, setOutcome] = useState<"RESOLVED" | "REJECTED">("RESOLVED");
  const [done, setDone] = useState<{ text: string; ref: string } | null>(null);

  useEffect(() => {
    let live = true;
    setError(null);
    ep.listGrievances(filter === "ALL" ? undefined : filter).then(
      (d) => live && setItems(d),
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [filter, tick]);

  const confirm = async (note: string) => {
    if (!act) return;
    const g = act.kind === "start" ? await ep.startGrievance(act.g.id) : await ep.resolveGrievance(act.g.id, outcome, note);
    setDone({ text: act.kind === "start" ? t("gr.doneStart") : outcome === "RESOLVED" ? t("gr.doneResolved") : t("gr.doneRejected"), ref: g.id.slice(0, 8).toUpperCase() });
    setAct(null);
    setTick((n) => n + 1);
  };

  return (
    <div className="screen-o3">
      <PageHeading title={t("gr.title")} lead={t("gr.lead")} />
      <PageGuide purpose={t("gr.guide.purpose")} canDo={[t("gr.guide.do1"), t("gr.guide.do2"), t("gr.guide.do3")]} next={t("gr.guide.next")} />
      <nav className="o3-segments" aria-label={t("gr.filter")}>
        {FILTERS.map((f) => (
          <button key={f} type="button" className={`vs-btn vs-btn-sm ${f === filter ? "vs-btn-primary" : "vs-btn-secondary"}`} aria-pressed={f === filter} onClick={() => setParams(f === "OPEN" ? {} : { status: f }, { replace: true })}>
            {tk(`gr.f.${f}`, f)}
          </button>
        ))}
      </nav>
      {done && (
        <Notice tone="green" title={done.text}>
          {t("gr.reference", { ref: done.ref })}
        </Notice>
      )}
      {error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={() => setTick((n) => n + 1)} />
      ) : !items ? (
        <LoadingState />
      ) : items.length === 0 ? (
        <EmptyState icon="check" title={t("gr.empty")} text={t("gr.emptyText")} />
      ) : (
        <ul className="o3-flags">
          {items.map((g) => {
            const d = daysUntil(g.sla_due_at);
            const final = g.status === "RESOLVED" || g.status === "REJECTED";
            return (
              <li key={g.id} className="o3-flag">
                <div className="o3-doc-head">
                  <p className="o3-doc-title">
                    {tk(`gr.subject.${g.subject_type}`, g.subject_type)}
                    <HelpTip term={tk(`gr.subject.${g.subject_type}`, g.subject_type)}>{tk(`gr.subjectTip.${g.subject_type}`, t("gr.subjectTip.APPLICATION"))}</HelpTip>
                  </p>
                  <StatusBadge tone={TONE[g.status] ?? "grey"} label={tk(`gr.s.${g.status}`, g.status)} />
                </div>
                <p className="o3-sub">
                  {t("gr.raised", { date: formatDate(g.created_at) })}
                  {!final && g.sla_due_at && (
                    <>
                      {" · "}
                      <span className={d !== null && d < 0 ? "o3-overdue" : undefined}>{d !== null && d < 0 ? t("gr.overdue", { n: -d }) : t("gr.dueBy", { date: formatDate(g.sla_due_at) })}</span>
                    </>
                  )}
                </p>
                <blockquote className="o3-quote">{g.description}</blockquote>
                {g.resolution_note && (
                  <p>
                    <strong>{t("gr.reply")}</strong> {g.resolution_note}
                  </p>
                )}
                <p>
                  <Link to={`/applications/${encodeURIComponent(g.application_id)}`}>{t("gr.openApp")}</Link>
                </p>
                {!final && (
                  <div className="o3-actions">
                    {g.status === "OPEN" && (
                      <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" onClick={() => setAct({ kind: "start", g })}>
                        {t("gr.start")}
                      </button>
                    )}
                    <button type="button" className="vs-btn vs-btn-primary vs-btn-sm" onClick={() => (setOutcome("RESOLVED"), setAct({ kind: "close", g }))}>
                      {t("gr.close")}
                    </button>
                  </div>
                )}
                {g.status === "OPEN" && <WhyLine>{t("gr.whyStart")}</WhyLine>}
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={!!act}
        title={act?.kind === "start" ? t("gr.startTitle") : t("gr.closeTitle")}
        confirmLabel={act?.kind === "start" ? t("gr.start") : t("gr.close")}
        reason={act?.kind === "close" ? { label: t("gr.note"), minLength: 10 } : undefined}
        errorText={(e) => errorText(e, i18n)}
        onCancel={() => setAct(null)}
        onConfirm={confirm}
      >
        <p>{act?.kind === "start" ? t("gr.startText") : t("gr.closeText")}</p>
        {act?.kind === "close" && (
          <fieldset className="o3-return">
            <legend>{t("gr.outcome")}</legend>
            {(["RESOLVED", "REJECTED"] as const).map((o) => (
              <label key={o} className="o3-check-line">
                <input type="radio" name="gr-outcome" checked={outcome === o} onChange={() => setOutcome(o)} />
                <span>
                  <strong>{tk(`gr.s.${o}`, o)}</strong>
                  <span className="o3-sub">{tk(`gr.outcomeWhy.${o}`, "")}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
      </ConfirmDialog>
    </div>
  );
}
