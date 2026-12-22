import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { Application, Grievance, GrievanceStatus } from "../../api/responses";
import { useI18n, type MessageKey } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, PageHeading, StatusBadge, useToast, type StatusTone, PageGuide } from "../../shared";

const STATUS: Record<GrievanceStatus, { tone: StatusTone; key: MessageKey }> = {
  OPEN: { tone: "blue", key: "griev.status.OPEN" },
  IN_PROGRESS: { tone: "amber", key: "griev.status.IN_PROGRESS" },
  RESOLVED: { tone: "green", key: "griev.status.RESOLVED" },
  REJECTED: { tone: "red", key: "griev.status.REJECTED" },
};
/** Subjects an applicant raises here (objections to a non-selection come from the result page). */
type Subject = "APPLICATION" | "DISBURSEMENT";
const MAX = 4000;

/** Grievance: raise a ticket about an application or a payment, and follow every ticket raised. */
export default function GrievancesScreen() {
  const i18n = useI18n();
  const { t, tk, formatDate } = i18n;
  const toast = useToast();
  const [params] = useSearchParams();
  const [apps, setApps] = useState<Application[] | null>(null);
  const [list, setList] = useState<Grievance[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [appId, setAppId] = useState(params.get("app") ?? "");
  const [subject, setSubject] = useState<Subject>("APPLICATION");
  const [paymentId, setPaymentId] = useState("");
  const [payments, setPayments] = useState<Array<{ id: string; label: string }>>([]);
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [a, g] = await Promise.all([ep.listApplications(), ep.listGrievances()]);
      setApps(a);
      setList([...g].sort((x, y) => y.created_at.localeCompare(x.created_at)));
      setAppId((cur) => (cur && a.some((x) => x.id === cur) ? cur : (a[0]?.id ?? "")));
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // A payment grievance names one of the application's payments.
  useEffect(() => {
    setPaymentId("");
    setPayments([]);
    if (subject !== "DISBURSEMENT" || !appId) return;
    ep.listDisbursements(appId).then(
      (d) => setPayments(d.map((p) => ({ id: p.id, label: t("griev.paymentOption", { n: p.installment_no, date: formatDate(p.disbursed_at ?? p.scheduled_date) || "-" }) }))),
      () => setPayments([]),
    );
  }, [subject, appId, t, formatDate]);

  const appNo = (id: string) => apps?.find((a) => a.id === id)?.application_no ?? "";
  const tooShort = text.trim().length < 10;
  const needsPayment = subject === "DISBURSEMENT" && !paymentId;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (needsPayment || tooShort) document.getElementById(needsPayment ? "gr-pay" : "gr-text")?.focus();
    if (!appId || tooShort || needsPayment) return;
    setConfirming(true);
  };

  return (
    <div className="screen-s2">
      <PageHeading title={t("nav.grievanceTab")} lead={t("griev.lead")} />
      <PageGuide purpose={t("g.griev.purpose")} canDo={[t("g.griev.do1"), t("g.griev.do2")]} next={t("g.griev.next")} />
      {error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={() => void load()} />
      ) : !apps || !list ? (
        <LoadingState />
      ) : (
        <div className="vs-two-col">
          <section aria-labelledby="gr-list">
            <h2 id="gr-list" className="vs-section-title">
              {t("griev.myTickets")}
            </h2>
            {list.length === 0 ? (
              <EmptyState icon="help" title={t("griev.emptyTitle")} text={t("griev.emptyText")} />
            ) : (
              <ul className="s2-tickets">
                {list.map((g) => {
                  const s = STATUS[g.status] ?? { tone: "grey" as const, key: "griev.status.OPEN" as MessageKey };
                  return (
                    <li key={g.id} className="vs-card vs-card-white">
                      <div className="s2-app-head">
                        <div>
                          <p className="s2-app-no">{t("griev.ticket", { id: g.id.slice(0, 8).toUpperCase() })}</p>
                          <p className="s2-ticket-subject">
                            {tk(`griev.subject.${g.subject_type}`, t("griev.subject.APPLICATION"))} · {appNo(g.application_id)}
                          </p>
                        </div>
                        <StatusBadge tone={s.tone} label={t(s.key)} />
                      </div>
                      <p className="s2-ticket-text">{g.description}</p>
                      <dl className="vs-kv">
                        <dt>{t("griev.raisedOn")}</dt>
                        <dd>{formatDate(g.created_at, true)}</dd>
                        {g.sla_due_at && g.status !== "RESOLVED" && g.status !== "REJECTED" && (
                          <>
                            <dt>{t("griev.replyBy")}</dt>
                            <dd>{formatDate(g.sla_due_at)}</dd>
                          </>
                        )}
                        {g.resolution_note && (
                          <>
                            <dt>{t("griev.reply")}</dt>
                            <dd>{g.resolution_note}</dd>
                          </>
                        )}
                      </dl>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <form className="vs-card" onSubmit={submit} noValidate aria-labelledby="gr-new">
            <h2 id="gr-new" className="vs-card-title">
              {t("griev.raise")}
            </h2>
            {apps.length === 0 ? (
              <p className="muted">{t("griev.needApplication")}</p>
            ) : (
              <>
                <div className="vs-field">
                  <label htmlFor="gr-app">{t("griev.application")}</label>
                  <select id="gr-app" value={appId} onChange={(e) => setAppId(e.target.value)}>
                    {apps.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.application_no} · {a.academic_year}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="vs-field">
                  <label htmlFor="gr-subject">{t("griev.about")}</label>
                  <select id="gr-subject" value={subject} onChange={(e) => setSubject(e.target.value as Subject)}>
                    <option value="APPLICATION">{t("griev.subject.APPLICATION")}</option>
                    <option value="DISBURSEMENT">{t("griev.subject.DISBURSEMENT")}</option>
                  </select>
                </div>
                {subject === "DISBURSEMENT" && (
                  <div className="vs-field">
                    <label htmlFor="gr-pay">{t("griev.payment")}</label>
                    <select id="gr-pay" value={paymentId} aria-invalid={touched && needsPayment} aria-describedby={touched && needsPayment ? "gr-pay-error" : undefined} onChange={(e) => setPaymentId(e.target.value)}>
                      <option value="">{t("apply2.choose")}</option>
                      {payments.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                    {payments.length > 0 && touched && needsPayment && (
                      <p id="gr-pay-error" className="vs-field-error" role="alert">
                        {t("griev.paymentNeeded")}
                      </p>
                    )}
                    {payments.length === 0 && <p className="vs-field-hint">{t("griev.noPayments")}</p>}
                  </div>
                )}
                <div className="vs-field">
                  <label htmlFor="gr-text">{t("griev.describe")}</label>
                  <textarea
                    id="gr-text"
                    rows={6}
                    maxLength={MAX}
                    value={text}
                    aria-invalid={touched && tooShort}
                    aria-describedby="gr-text-hint"
                    onChange={(e) => setText(e.target.value)}
                  />
                  <p id="gr-text-hint" className={touched && tooShort ? "vs-field-error" : "vs-field-hint"} role={touched && tooShort ? "alert" : undefined}>
                    {touched && tooShort ? t("griev.tooShort") : t("griev.describeHint", { n: MAX - text.length })}
                  </p>
                </div>
                <button type="submit" className="vs-btn vs-btn-primary" disabled={subject === "DISBURSEMENT" && payments.length === 0}>
                  {t("griev.submit")}
                </button>
              </>
            )}
          </form>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        title={t("griev.confirmTitle")}
        confirmLabel={t("griev.submit")}
        errorText={(e) => errorText(e, i18n)}
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          await ep.raiseGrievance({
            application_id: appId,
            subject_type: subject,
            ...(subject === "DISBURSEMENT" ? { disbursement_id: paymentId } : {}),
            description: text.trim(),
          });
          setConfirming(false);
          setText("");
          setTouched(false);
          toast.show(t("griev.raised"), "green");
          await load();
        }}
      >
        <p>{t("griev.confirmText", { number: appNo(appId) })}</p>
      </ConfirmDialog>
    </div>
  );
}
