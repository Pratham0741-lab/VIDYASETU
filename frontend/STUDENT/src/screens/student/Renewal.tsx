import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import * as ep from "../../api/endpoints";
import type { Application, Renewal, RenewalList } from "../../api/responses";
import { useI18n } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, Notice, PageGuide, PageHeading, ProgressTimeline, StatusBadge, useToast, type StatusTone, type TimelineStep } from "../../shared";

const TONE: Record<string, StatusTone> = { PENDING: "amber", RETURNED: "red", ENDORSED: "blue", APPROVED: "green", DISCONTINUED: "red" };
const MIN = 10;
const MAX = 5000;
interface Item {
  app: Application;
  list: RenewalList;
}

/** A returned report whose date has passed. It can still be sent. */
const isOverdue = (r: Renewal) => r.verification_status === "RETURNED" && !!r.return_due_at && new Date(r.return_due_at).getTime() < Date.now();

/** null when the scheme has no renewals; other errors are rethrown. */
const ifRenewable = (id: string): Promise<RenewalList | null> =>
  ep.listRenewals(id).catch((e) => {
    if (e instanceof ApiError && e.reason === "scheme_not_renewable") return null;
    throw e;
  });

/**
 * Yearly renewal of a sanctioned award: send the progress report for the next
 * year, then follow it through the institute and the Ministry. The year is
 * worked out by the server, so it cannot be mistyped.
 */
export default function RenewalScreen() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const only = params.get("app");
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const apps = (await ep.listApplications()).filter((a) => a.current_stage === "MINISTRY_APPROVED" || a.current_stage === "DISBURSED");
      const lists = await Promise.all(apps.map((a) => ifRenewable(a.id)));
      setItems(apps.flatMap((app, i) => (lists[i] ? [{ app, list: lists[i] as RenewalList }] : [])));
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const shown = items?.filter((x) => !only || x.app.id === only) ?? null;
  return (
    <div className="screen-s2">
      <PageHeading title={t("ren.title")} lead={t("ren.lead")} />
      <PageGuide purpose={t("ren.guide.purpose")} canDo={[t("ren.guide.do1"), t("ren.guide.do2")]} next={t("ren.guide.next")} />
      {error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={() => void load()} />
      ) : !shown ? (
        <LoadingState />
      ) : shown.length === 0 ? (
        <EmptyState
          icon="clock"
          title={t("ren.emptyTitle")}
          text={t("ren.emptyText")}
          action={
            <Link to="/dashboard" className="vs-btn vs-btn-secondary">
              {t("nav.myApplications")}
            </Link>
          }
        />
      ) : (
        shown.map((x) => <Award key={x.app.id} item={x} onSent={load} />)
      )}
    </div>
  );
}

function Award({ item: { app, list }, onSent }: { item: Item; onSent: () => Promise<void> }) {
  const { t, tk, formatDate } = useI18n();
  const { next } = list;
  const why = next.blocked_reason;
  return (
    <section className="s2-stack" aria-labelledby={`ren-${app.id}`}>
      <h2 id={`ren-${app.id}`} className="vs-section-title">
        {t("ren.award", { number: app.application_no })}
      </h2>
      {why && why !== "IN_PROGRESS" && (
        <Notice tone={why === "DISCONTINUED" ? "red" : "blue"} title={t(why === "DISCONTINUED" ? "ren.stoppedTitle" : "ren.notYetTitle")}>
          <p>{tk(`ren.block.${why}`, "", { year: next.academic_year })}</p>
          {(why === "DISCONTINUED" || why === "YEAR_NOT_RECORDED") && (
            <p className="s2-actions">
              <Link className="vs-btn vs-btn-secondary vs-btn-sm" to={`/grievances?app=${encodeURIComponent(app.id)}`}>
                {t("status.raiseGrievance")}
              </Link>
            </p>
          )}
        </Notice>
      )}
      {next.can_submit && next.academic_year_number !== null && <RenewalForm app={app} year={next.academic_year} number={next.academic_year_number} onSent={onSent} />}
      {list.renewals
        .filter((r) => r.verification_status === "RETURNED")
        .map((r) => (
          <RenewalForm key={r.resubmitted_at ?? r.id} app={app} year={r.academic_year} number={r.academic_year_number} returned={r} onSent={onSent} />
        ))}
      {list.renewals.length > 0 && (
        <ul className="s2-tickets">
          {[...list.renewals].reverse().map((r) => (
            <li key={r.id} className="vs-card vs-card-white s2-renewal">
              <div className="s2-app-head">
                <div>
                  <p className="s2-app-no">{t("ren.yearTitle", { year: r.academic_year, n: r.academic_year_number })}</p>
                  <p className="s2-ticket-subject">
                    {t("ren.sentOn", { date: formatDate(r.created_at) })}
                    {r.resubmitted_at && <> · {t("ren.resentOn", { date: formatDate(r.resubmitted_at) })}</>}
                  </p>
                </div>
                <span className="s2-actions">
                  {isOverdue(r) && <StatusBadge tone="red" label={t("ren.overdue")} />}
                  <StatusBadge tone={TONE[r.verification_status] ?? "grey"} label={tk(`ren.s.${r.verification_status}`, r.verification_status)} />
                </span>
              </div>
              <p className="s2-ticket-text">{tk(`ren.say.${r.verification_status}`, "")}</p>
              <ProgressTimeline steps={steps(r, t, formatDate)} label={t("ren.progress")} />
              <dl className="vs-kv">
                <dt>{t("ren.passed")}</dt>
                <dd>{t(r.passed_previous_year ? "ren.yes" : "ren.no")}</dd>
                <dt>{t("ren.marks")}</dt>
                <dd>{r.percentage_obtained === null ? t("ren.marksNone") : `${r.percentage_obtained}%`}</dd>
                <dt>{t("ren.report")}</dt>
                <dd className="s2-ticket-text">{r.progress_report}</dd>
                {r.return_remarks && (
                  <>
                    <dt>{t("ren.returnReason")}</dt>
                    <dd>{r.return_remarks}</dd>
                  </>
                )}
                {r.endorsement_remarks && (
                  <>
                    <dt>{t("ren.instituteSaid")}</dt>
                    <dd>{r.endorsement_remarks}</dd>
                  </>
                )}
                {r.decision_remarks && (
                  <>
                    <dt>{t("ren.ministrySaid")}</dt>
                    <dd>{r.decision_remarks}</dd>
                  </>
                )}
              </dl>
              {r.verification_status === "APPROVED" && (
                <p className="s2-actions">
                  <Link className="vs-btn vs-btn-secondary vs-btn-sm" to={`/applications/${encodeURIComponent(app.id)}`}>
                    {t("ren.seePayments")}
                  </Link>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type I18n = ReturnType<typeof useI18n>;
function steps(r: Renewal, t: I18n["t"], date: I18n["formatDate"]): TimelineStep[] {
  const s = r.verification_status;
  const decided = s === "APPROVED" || s === "DISCONTINUED";
  return [
    { key: "sent", label: t("ren.step.sent"), state: "done", meta: date(r.created_at) },
    { key: "institute", label: t("ren.step.institute"), state: s === "PENDING" ? "current" : s === "RETURNED" ? "returned" : "done", meta: r.endorsed_at ? date(r.endorsed_at) : s === "RETURNED" && r.returned_at ? date(r.returned_at) : undefined },
    { key: "ministry", label: t("ren.step.ministry"), state: s === "APPROVED" ? "done" : s === "DISCONTINUED" ? "rejected" : s === "ENDORSED" ? "current" : "pending", meta: decided && r.verified_at ? date(r.verified_at) : undefined },
  ];
}

/** The report for a new year, or - with `returned` - the one the institute sent back, to correct. */
function RenewalForm({ app, year, number, returned, onSent }: { app: Application; year: string; number: number; returned?: Renewal; onSent: () => Promise<void> }) {
  const i18n = useI18n();
  const { t, formatDate } = i18n;
  const toast = useToast();
  const [passed, setPassed] = useState<boolean | null>(returned?.passed_previous_year ?? null);
  const [marks, setMarks] = useState(returned?.percentage_obtained == null ? "" : String(returned.percentage_obtained));
  const [report, setReport] = useState(returned?.progress_report ?? "");
  const [touched, setTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const id = (s: string) => `ren-${s}-${app.id}`;

  const pct = marks.trim() === "" ? null : Number(marks);
  const badMarks = pct !== null && !(pct >= 0 && pct <= 100);
  const short = report.trim().length < MIN;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (passed === null || badMarks || short) {
      // The first answer that needs correcting.
      document.getElementById(id(passed === null ? "passed-yes" : badMarks ? "marks" : "report"))?.focus();
      return;
    }
    setConfirming(true);
  };
  return (
    <>
      <form className="vs-card" onSubmit={submit} noValidate aria-labelledby={id("new")}>
        <h3 id={id("new")} className="vs-card-title">
          {t(returned ? "ren.fixTitle" : "ren.formTitle", { year })}
        </h3>
        {returned ? (
          <Notice tone="red" title={t("ren.returnReason")}>
            <p>{returned.return_remarks}</p>
            {returned.return_due_at && (
              <p>
                <strong>{t(isOverdue(returned) ? "ren.overdueText" : "ren.dueBy", { date: formatDate(returned.return_due_at) })}</strong>
              </p>
            )}
          </Notice>
        ) : (
          <p>{t("ren.formText", { n: number })}</p>
        )}
        <div className="s2-stack">
          <fieldset className="s2-choice" aria-describedby={touched && passed === null ? id("passed-err") : undefined}>
            <legend>{t("ren.passedQ")}</legend>
            {[true, false].map((v) => (
              <label key={String(v)}>
                <input type="radio" id={id(v ? "passed-yes" : "passed-no")} name={id("passed")} checked={passed === v} onChange={() => setPassed(v)} />
                <span>{t(v ? "ren.yes" : "ren.no")}</span>
              </label>
            ))}
            {passed === false && <p className="vs-field-hint">{t("ren.notPassedHint")}</p>}
            {touched && passed === null && (
              <p id={id("passed-err")} className="vs-field-error" role="alert">
                {t("ren.passedNeeded")}
              </p>
            )}
          </fieldset>
          <div className="vs-field">
            <label htmlFor={id("marks")}>{t("ren.marksLabel")}</label>
            <input id={id("marks")} type="number" inputMode="decimal" min={0} max={100} step="0.01" value={marks} aria-invalid={touched && badMarks} aria-describedby={id("marks-hint")} onChange={(e) => setMarks(e.target.value)} />
            <p id={id("marks-hint")} className={touched && badMarks ? "vs-field-error" : "vs-field-hint"} role={touched && badMarks ? "alert" : undefined}>
              {t(touched && badMarks ? "ren.marksBad" : "ren.marksHint")}
            </p>
          </div>
          <div className="vs-field">
            <label htmlFor={id("report")}>{t("ren.reportLabel")}</label>
            <textarea id={id("report")} rows={7} maxLength={MAX} value={report} aria-invalid={touched && short} aria-describedby={id("report-hint")} onChange={(e) => setReport(e.target.value)} />
            <p id={id("report-hint")} className={touched && short ? "vs-field-error" : "vs-field-hint"} role={touched && short ? "alert" : undefined}>
              {touched && short ? t("ren.reportShort", { n: MIN }) : t("ren.reportHint", { n: MAX - report.length })}
            </p>
          </div>
        </div>
        <div className="s2-form-actions">
          <button type="submit" className="vs-btn vs-btn-primary">
            {t(returned ? "ren.sendAgain" : "ren.send")}
          </button>
        </div>
      </form>
      {/* Outside the form: the dialog has its own form, and forms cannot be nested. */}
      <ConfirmDialog
        open={confirming}
        title={t("ren.confirmTitle", { year })}
        confirmLabel={t(returned ? "ren.sendAgain" : "ren.send")}
        errorText={(e) => errorText(e, i18n)}
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          const answers = { passed_previous_year: passed === true, ...(pct === null ? {} : { percentage_obtained: pct }), progress_report: report.trim() };
          await (returned ? ep.resubmitRenewal(returned.id, answers) : ep.submitRenewal(app.id, { academic_year: year, academic_year_number: number, ...answers }));
          setConfirming(false);
          toast.show(t("ren.sent"), "green");
          await onSent();
        }}
      >
        <p>{t("ren.confirmText")}</p>
      </ConfirmDialog>
    </>
  );
}
