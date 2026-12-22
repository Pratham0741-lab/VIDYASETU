import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { OfficerRenewal } from "../../api/responses";
import { useAuth } from "../../auth/AuthProvider";
import { can } from "../../auth/permissions";
import { useI18n } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import { ConfirmDialog, EmptyState, ErrorState, HelpTip, LoadingState, Notice, PageGuide, PageHeading, StatusBadge, WhyLine, type StatusTone } from "../../shared";
import { conflictReason } from "./common";

const FILTERS = ["PENDING", "RETURNED", "ENDORSED", "APPROVED", "DISCONTINUED", "ALL"] as const;
type Filter = (typeof FILTERS)[number];
type Action = "endorse" | "return" | "check" | "approve" | "stop";
const TONE: Record<string, StatusTone> = { PENDING: "amber", RETURNED: "red", ENDORSED: "blue", APPROVED: "green", DISCONTINUED: "red" };
const VERDICT_TONE: Record<string, StatusTone> = { PASS: "green", FAIL: "red", ERROR: "amber" };

/** A returned report whose date has passed. The student can still send it. */
const isOverdue = (r: OfficerRenewal) => r.verification_status === "RETURNED" && !!r.return_due_at && new Date(r.return_due_at).getTime() < Date.now();

/** An approval must be for the year right after the recorded one (the API's rule). */
const wrongYear = (r: OfficerRenewal) => r.recorded_year !== null && r.academic_year_number !== r.recorded_year + 1;

/**
 * Yearly renewals of sanctioned awards. The institute confirms the student's
 * progress report or sends it back with a reason, then the Ministry checks the scheme's year limit and
 * approves or stops the award. District and State officers read only.
 */
export default function RenewalsScreen() {
  const i18n = useI18n();
  const { t, tk, formatDate } = i18n;
  const { me } = useAuth();
  const institute = can(me?.role, "renewal.endorse");
  const ministry = can(me?.role, "renewal.decide");
  const home: Filter = institute ? "PENDING" : ministry ? "ENDORSED" : "ALL";
  const [params, setParams] = useSearchParams();
  const filter: Filter = (FILTERS as readonly string[]).includes(params.get("status") ?? "") ? (params.get("status") as Filter) : home;
  const [data, setData] = useState<{ total: number; renewals: OfficerRenewal[] } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  const [act, setAct] = useState<{ kind: Action; r: OfficerRenewal } | null>(null);
  const [remark, setRemark] = useState("");
  const [done, setDone] = useState<{ title: string; text: string; tone: StatusTone } | null>(null);

  useEffect(() => {
    let live = true;
    setError(null);
    setData(null);
    ep.listRenewals(filter === "ALL" ? undefined : filter).then(
      (d) => live && setData(d),
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [filter, tick]);

  const open = (kind: Action, r: OfficerRenewal) => {
    setRemark("");
    setDone(null);
    setAct({ kind, r });
  };
  const confirm = async (reason: string) => {
    if (!act) return;
    const { kind, r } = act;
    const no = r.application_no;
    if (kind === "endorse") {
      await ep.endorseRenewal(r.id, remark.trim() || undefined);
      setDone({ tone: "green", title: t("rn.done.endorse"), text: t("rn.done.endorseText", { number: no }) });
    } else if (kind === "return") {
      const { return_due_at: due } = await ep.returnRenewal(r.id, reason);
      setDone({ tone: "green", title: t("rn.done.return"), text: due ? t("rn.done.returnBy", { number: no, date: formatDate(due) }) : t("rn.done.returnText", { number: no }) });
    } else if (kind === "check") {
      const { verdict } = await ep.checkRenewal(r.id);
      setDone({ tone: VERDICT_TONE[verdict] ?? "grey", title: tk(`rn.verdict.${verdict}`, verdict), text: `${no}: ${tk(`rn.verdictWhy.${verdict}`, "")}` });
    } else if (kind === "approve") {
      const { schedule } = await ep.decideRenewal(r.id, "APPROVE");
      const n = schedule?.instalments.length ?? 0;
      setDone({ tone: "green", title: t("rn.done.approve"), text: n ? t("rn.done.approveText", { number: no, n }) : t("rn.done.approveNone", { number: no }) });
    } else {
      await ep.decideRenewal(r.id, "DISCONTINUE", reason);
      setDone({ tone: "grey", title: t("rn.done.stop"), text: t("rn.done.stopText", { number: no }) });
    }
    setAct(null);
    setTick((n) => n + 1);
  };
  // These reasons mean another officer acted first.
  const actionError = (e: unknown) => (["not_pending", "not_endorsed", "renewal_changed"].includes(conflictReason(e) ?? "") ? t("rn.changed") : errorText(e, i18n));

  return (
    <div className="screen-o3">
      <PageHeading title={t("rn.title")} lead={t("rn.lead")} />
      <PageGuide purpose={t("rn.guide.purpose")} canDo={[t("rn.guide.do1"), t("rn.guide.do2"), t("rn.guide.do3")]} next={t(institute ? "rn.guide.nextInstitute" : ministry ? "rn.guide.nextMinistry" : "rn.guide.nextRead")} />
      <nav className="o3-segments" aria-label={t("rn.filter")}>
        {FILTERS.map((f) => (
          <button key={f} type="button" className={`vs-btn vs-btn-sm ${f === filter ? "vs-btn-primary" : "vs-btn-secondary"}`} aria-pressed={f === filter} onClick={() => (setDone(null), setParams({ status: f }, { replace: true }))}>
            {tk(`rn.f.${f}`, f)}
          </button>
        ))}
      </nav>
      {done && (
        <Notice tone={done.tone} title={done.title}>
          {done.text}
        </Notice>
      )}
      {error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={() => setTick((n) => n + 1)} />
      ) : !data ? (
        <LoadingState />
      ) : data.renewals.length === 0 ? (
        <EmptyState icon="check" title={t("rn.empty")} text={t("rn.emptyText")} />
      ) : (
        <>
          {data.total > data.renewals.length && <WhyLine>{t("rn.more", { n: data.renewals.length, total: data.total })}</WhyLine>}
          <ul className="o3-flags">
            {data.renewals.map((r) => (
              <li key={r.id} className="o3-flag">
                <div className="o3-doc-head">
                  <p className="o3-doc-title">
                    <Link to={`/applications/${encodeURIComponent(r.parent_application_id)}`} className="o3-app-link">
                      {r.application_no}
                    </Link>
                  </p>
                  <span className="o3-actions">
                    {isOverdue(r) && <StatusBadge tone="red" label={t("rn.overdue")} />}
                    <StatusBadge tone={TONE[r.verification_status] ?? "grey"} label={tk(`rn.s.${r.verification_status}`, r.verification_status)} />
                  </span>
                </div>
                <p className="o3-sub">{t("rn.line", { scheme: r.scheme_code, year: r.academic_year, n: r.academic_year_number, date: formatDate(r.created_at) })}</p>
                <dl className="vs-kv">
                  <dt>{t("rn.institute")}</dt>
                  <dd>{r.institution_name ?? r.institution_code ?? t("o.none")}</dd>
                  <dt>{t("rn.passed")}</dt>
                  <dd>{t(r.passed_previous_year ? "rn.yes" : "rn.no")}</dd>
                  <dt>{t("rn.marks")}</dt>
                  <dd>{r.percentage_obtained === null ? t("o.none") : `${r.percentage_obtained}%`}</dd>
                  <dt>
                    {t("rn.recorded")}
                    <HelpTip term={t("rn.recorded")}>{t("rn.recordedTip")}</HelpTip>
                  </dt>
                  <dd>{r.recorded_year ?? t("o.none")}</dd>
                </dl>
                <p className="o3-doc-title">{t("rn.report")}</p>
                <blockquote className="o3-quote">{r.progress_report}</blockquote>
                {r.returned_at && (
                  <p>
                    <strong>{t("rn.returnedOn", { date: formatDate(r.returned_at) })}</strong> {r.return_remarks} {r.resubmitted_at && t("rn.resentOn", { date: formatDate(r.resubmitted_at) })}
                  </p>
                )}
                {r.verification_status === "RETURNED" && <WhyLine tone={isOverdue(r) ? "amber" : undefined}>{r.return_due_at ? t(isOverdue(r) ? "rn.overdueText" : "rn.waitUntil", { date: formatDate(r.return_due_at) }) : t("rn.waitStudent")}</WhyLine>}
                {r.endorsed_at && (
                  <p>
                    <strong>{t("rn.endorsedOn", { date: formatDate(r.endorsed_at) })}</strong> {r.endorsement_remarks}
                  </p>
                )}
                {r.continuation_verdict && (
                  <div>
                    <StatusBadge tone={VERDICT_TONE[r.continuation_verdict] ?? "grey"} label={tk(`rn.verdict.${r.continuation_verdict}`, r.continuation_verdict)} />
                  </div>
                )}
                {r.decision_remarks && (
                  <p>
                    <strong>{t("rn.decision")}</strong> {r.decision_remarks}
                  </p>
                )}
                {r.verification_status === "PENDING" &&
                  (institute ? (
                    <>
                      <div className="o3-actions">
                        <button type="button" className="vs-btn vs-btn-primary vs-btn-sm" onClick={() => open("endorse", r)}>
                          {t("rn.endorse")}
                        </button>
                        <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" onClick={() => open("return", r)}>
                          {t("rn.return")}
                        </button>
                      </div>
                      <WhyLine>{t("rn.whyEndorse")}</WhyLine>
                    </>
                  ) : (
                    <WhyLine>{t("rn.waitInstitute")}</WhyLine>
                  ))}
                {r.verification_status === "ENDORSED" &&
                  (ministry ? (
                    <>
                      <div className="o3-actions">
                        {r.continuation_verdict === "PASS" ? (
                          <button type="button" className="vs-btn vs-btn-primary vs-btn-sm" disabled={wrongYear(r)} onClick={() => open("approve", r)}>
                            {t("rn.approve")}
                          </button>
                        ) : (
                          <button type="button" className="vs-btn vs-btn-primary vs-btn-sm" onClick={() => open("check", r)}>
                            {t(r.continuation_verdict ? "rn.checkAgain" : "rn.check")}
                          </button>
                        )}
                        <button type="button" className="vs-btn vs-btn-danger vs-btn-sm" onClick={() => open("stop", r)}>
                          {t("rn.stop")}
                        </button>
                      </div>
                      {wrongYear(r) ? (
                        <WhyLine tone="amber">{t("rn.wrongYear", { n: r.academic_year_number, recorded: r.recorded_year ?? "" })}</WhyLine>
                      ) : r.continuation_verdict ? (
                        <WhyLine tone={r.continuation_verdict === "PASS" ? undefined : "amber"}>{tk(`rn.verdictWhy.${r.continuation_verdict}`, "")}</WhyLine>
                      ) : (
                        <WhyLine>{t("rn.whyCheck")}</WhyLine>
                      )}
                    </>
                  ) : (
                    <WhyLine>{t("rn.waitMinistry")}</WhyLine>
                  ))}
              </li>
            ))}
          </ul>
        </>
      )}
      <ConfirmDialog
        open={!!act}
        title={act ? t(`rn.dlg.${act.kind}`, { number: act.r.application_no }) : ""}
        confirmLabel={act ? t(act.kind === "endorse" ? "rn.endorse" : act.kind === "return" ? "rn.return" : act.kind === "check" ? "rn.check" : act.kind === "approve" ? "rn.approve" : "rn.stop") : ""}
        tone={act?.kind === "stop" ? "danger" : "primary"}
        reason={act?.kind === "stop" || act?.kind === "return" ? { label: t(act.kind === "stop" ? "rn.stopReason" : "rn.returnReason"), minLength: 10 } : undefined}
        errorText={actionError}
        onCancel={() => setAct(null)}
        onConfirm={confirm}
      >
        <p>{act ? t(`rn.dlgText.${act.kind}`, { year: act.r.academic_year }) : ""}</p>
        {act?.kind === "endorse" && (
          <div className="vs-field">
            <label htmlFor="rn-remark">{t("rn.remark")}</label>
            <textarea id="rn-remark" rows={3} maxLength={2000} value={remark} onChange={(e) => setRemark(e.target.value)} />
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
