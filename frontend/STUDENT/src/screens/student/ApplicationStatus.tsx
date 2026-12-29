import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import * as ep from "../../api/endpoints";
import type {
  Application,
  ApplicationContacts,
  ApplicationDocuments,
  ApplicationHistory,
  DeficiencyList,
  Disbursement,
  SelectionResult,
  Stage,
  TrackResult,
  TrackStepKey,
} from "../../api/responses";
import { useI18n, type MessageKey } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import { useSchemeCatalogue } from "../../schemes";
import {
  Accordion,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  PageHeading,
  ProgressTimeline,
  StatusBadge,
  useToast,
  VsIcon,
  type StatusTone,
  type TimelineStep, PageGuide
} from "../../shared";
import { documentBadge } from "./documents";
import { useGateReasons } from "./gateReasons";
import { ReturnedBanner, useReturnedReasons } from "./MyApplications";
import { progressStatus, WITHDRAWABLE } from "./status";

const STEP_LABEL: Record<TrackStepKey, MessageKey> = {
  SUBMITTED: "stage.submitted",
  INSTITUTE: "stage.institute",
  DISTRICT: "stage.district",
  STATE: "stage.state",
  MINISTRY: "stage.ministry",
  SELECTED: "stage.selected",
  SANCTIONED: "stage.sanctioned",
  PAID: "stage.paid",
};

interface Loaded {
  app: Application;
  track: TrackResult | null;
  history: ApplicationHistory | null;
  contacts: ApplicationContacts | null;
  docs: ApplicationDocuments | null;
  deficiencies: DeficiencyList | null;
  selection: SelectionResult | null;
  payments: Disbursement[] | null;
}

/** null on 404 (nothing yet, e.g. no selection); other errors are rethrown. */
const orNull = <T,>(p: Promise<T>): Promise<T | null> =>
  p.catch((e) => {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  });
/** Optional sections: a failure leaves that section empty rather than failing the page. */
const soft = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

export default function ApplicationStatusScreen() {
  const { id = "" } = useParams();
  const i18n = useI18n();
  const { t, formatDate } = i18n;
  const toast = useToast();
  const { schemes } = useSchemeCatalogue();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const app = await ep.getApplication(id);
      const after = app.current_stage === "MINISTRY_APPROVED" || app.current_stage === "DISBURSED";
      const [track, history, contacts, docs, deficiencies, selection, payments] = await Promise.all([
        soft(ep.trackApplication(app.application_no)),
        soft(ep.getApplicationHistory(app.id)),
        soft(ep.getApplicationContacts(app.id)),
        soft(ep.listDocuments(app.id)),
        app.current_stage === "DEFECTIVE" ? soft(ep.listDeficiencies(app.id)) : Promise.resolve(null),
        after ? soft(orNull(ep.getSelectionResult(app.id))) : Promise.resolve(null),
        after ? soft(ep.listDisbursements(app.id)) : Promise.resolve([] as Disbursement[]),
      ]);
      setData({ app, track, history, contacts, docs, deficiencies, selection, payments });
    } catch (e) {
      setError(e);
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <div className="screen-s2">
        <PageHeading title={t("status.title")} />
        {notFound ? (
          <EmptyState title={t("status.notFound")} action={<Link to="/dashboard" className="vs-btn vs-btn-secondary">{t("nav.myApplications")}</Link>} />
        ) : (
          <ErrorState reference={errorRequestId(error)} onRetry={() => void load()} />
        )}
      </div>
    );
  }
  if (!data) return <LoadingState />;

  const { app } = data;
  const stage = app.current_stage as Stage;
  const badge = progressStatus(stage, data.track?.steps);
  const scheme = schemes?.find((s) => s.versionId === app.scheme_version_id);
  const held = data.selection?.current_outcome === "HELD";
  const notSelected = data.selection?.current_outcome === "NOT_SELECTED";

  const steps: TimelineStep[] = (data.track?.steps ?? []).map((s) => {
    const state = held && s.key === "SELECTED" && s.state === "current" ? "held" : s.state;
    return {
      key: s.key,
      label: t(STEP_LABEL[s.key]),
      state,
      meta: s.at ? formatDate(s.at) : undefined,
      note: state === "held" ? t("status.heldNote") : undefined,
    };
  });

  return (
    <div className="screen-s2">
      <PageHeading
        eyebrow={app.application_no}
        title={scheme?.name ?? t("status.title")}
        lead={t("status.lead", { year: app.academic_year })}
        actions={
          <>
            <button type="button" className="vs-btn vs-btn-secondary" onClick={() => window.print()}>
              <VsIcon name="print" size={18} />
              {t("status.print")}
            </button>
            {WITHDRAWABLE.has(stage) && (
              <button type="button" className="vs-btn vs-btn-danger" onClick={() => setWithdrawing(true)}>
                {t("status.withdraw")}
              </button>
            )}
          </>
        }
      />
      <PageGuide purpose={t("g.status.purpose")} canDo={[t("g.status.do1"), t("g.status.do2"), t("g.status.do3")]} next={t("g.status.next")} />

      {stage === "DEFECTIVE" && <ReturnedBanner app={app} list={data.deficiencies} />}
      {stage === "WITHDRAWN" && (
        <div className="s2-gap">
          <Notice tone="grey" title={t("status.withdrawnTitle")}>
            {t("status.withdrawnText")}
          </Notice>
        </div>
      )}
      {stage === "REJECTED" && (
        <div className="s2-gap">
          <Notice tone="red" title={t("track.rejectedTitle")}>
            <p>{t("status.rejectedText")}</p>
            <p className="s2-actions">
              <Link className="vs-btn vs-btn-secondary vs-btn-sm" to={`/grievances?app=${encodeURIComponent(app.id)}`}>
                {t("status.raiseGrievance")}
              </Link>
            </p>
          </Notice>
        </div>
      )}
      {notSelected && (
        <div className="s2-gap">
          <Notice tone="amber" title={t("status.notSelectedTitle")}>
            <p>{t("status.notSelectedText")}</p>
            <p className="s2-actions">
              <Link className="vs-btn vs-btn-secondary vs-btn-sm" to={`/result?app=${encodeURIComponent(app.id)}`}>
                {t("nav.resultTab")}
              </Link>
            </p>
          </Notice>
        </div>
      )}

      <section className="vs-card vs-card-white s2-gap" aria-labelledby="s2-progress">
        <div className="s2-app-head">
          <h2 id="s2-progress" className="vs-card-title">
            {t("status.progress")}
          </h2>
          <StatusBadge tone={badge.tone} label={t(badge.key)} />
        </div>
        {steps.length > 0 ? <ProgressTimeline steps={steps} label={t("status.progress")} /> : <p className="muted">{t("status.progressUnavailable")}</p>}
      </section>

      <Accordion
        defaultOpen="current"
        headingLevel={2}
        items={[
          {
            id: "current",
            title: t("status.acc.current"),
            aside: <StatusBadge tone={badge.tone} label={t(badge.key)} />,
            content: <CurrentStatus app={app} sentence={badge.sentence} />,
          },
          { id: "officer", title: t("status.acc.officer"), content: <Offices contacts={data.contacts} /> },
          { id: "checklist", title: t("status.acc.checklist"), content: <Checklist data={data} /> },
          { id: "milestones", title: t("status.acc.milestones"), content: <Milestones data={data} /> },
          { id: "payment", title: t("status.acc.payment"), content: <Payments payments={data.payments} app={app} /> },
          { id: "amount", title: t("status.acc.amount"), content: <AmountReceived payments={data.payments} /> },
        ]}
      />

      <p className="s2-actions s2-gap">
        <Link className="vs-btn vs-btn-secondary vs-btn-sm" to={`/documents?app=${encodeURIComponent(app.id)}`}>
          {t("nav.myDocuments")}
        </Link>
        <Link className="vs-btn vs-btn-secondary vs-btn-sm" to={`/grievances?app=${encodeURIComponent(app.id)}`}>
          {t("status.raiseGrievance")}
        </Link>
        {(stage === "MINISTRY_APPROVED" || stage === "DISBURSED") && (
          <Link className="vs-btn vs-btn-secondary vs-btn-sm" to={`/renewal?app=${encodeURIComponent(app.id)}`}>
            {t("nav.renewalTab")}
          </Link>
        )}
      </p>

      <ConfirmDialog
        open={withdrawing}
        title={t("status.withdrawTitle", { number: app.application_no })}
        confirmLabel={t("status.withdrawConfirm")}
        tone="danger"
        reason={{ label: t("status.withdrawReason"), minLength: 10 }}
        errorText={(e) => errorText(e, i18n)}
        onCancel={() => setWithdrawing(false)}
        onConfirm={async (reason) => {
          await ep.withdrawApplication(app.id, reason);
          setWithdrawing(false);
          toast.show(t("status.withdrawDone", { number: app.application_no }), "green");
          await load();
        }}
      >
        <p>{t("status.withdrawText")}</p>
      </ConfirmDialog>
    </div>
  );
}

function CurrentStatus({ app, sentence }: { app: Application; sentence: MessageKey }) {
  const { t, formatDate } = useI18n();
  return (
    <div>
      <p className="s2-sentence">{t(sentence)}</p>
      <dl className="vs-kv">
        <dt>{t("status.since")}</dt>
        <dd>{app.stage_entered_at ? formatDate(app.stage_entered_at, true) : t("apps.notYet")}</dd>
        {app.stage_due_at && (
          <>
            <dt>{app.current_stage === "DEFECTIVE" ? t("status.fixBy") : t("status.expectedBy")}</dt>
            <dd>{formatDate(app.stage_due_at)}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

const LEVEL_LABEL: Record<"INSTITUTE" | "DISTRICT" | "STATE", MessageKey> = {
  INSTITUTE: "status.level.INSTITUTE",
  DISTRICT: "status.level.DISTRICT",
  STATE: "status.level.STATE",
};

function Offices({ contacts }: { contacts: ApplicationContacts | null }) {
  const { t } = useI18n();
  if (!contacts) return <p className="muted">{t("status.officesUnavailable")}</p>;
  if (contacts.offices.length === 0) return <p className="muted">{t("status.officesNone")}</p>;
  return (
    <>
      <ol className="s2-offices">
        {contacts.offices.map((o) => (
          <li key={o.level} className="vs-card">
            <p className="s2-office-level">{t(LEVEL_LABEL[o.level])}</p>
            <p className="s2-office-name">{o.name}</p>
            <dl className="vs-kv">
              <dt>{t("status.email")}</dt>
              <dd>{o.helpdesk_email ? <a href={`mailto:${o.helpdesk_email}`}>{o.helpdesk_email}</a> : t("status.notListed")}</dd>
              <dt>{t("status.phone")}</dt>
              <dd>{o.helpdesk_phone ? <a href={`tel:${o.helpdesk_phone.replace(/\s+/g, "")}`}>{o.helpdesk_phone}</a> : t("status.notListed")}</dd>
              <dt>{t("status.hours")}</dt>
              <dd>{o.helpdesk_hours ?? t("status.notListed")}</dd>
            </dl>
          </li>
        ))}
      </ol>
      <p className="vs-field-hint">{t("status.officesNote")}</p>
    </>
  );
}

type Answer = "yes" | "no" | "pending";
const ANSWER: Record<Answer, { tone: StatusTone; key: MessageKey }> = {
  yes: { tone: "green", key: "status.answer.yes" },
  no: { tone: "red", key: "status.answer.no" },
  pending: { tone: "amber", key: "status.answer.pending" },
};

function Checklist({ data }: { data: Loaded }) {
  const { t, tk } = useI18n();
  const step = (key: TrackStepKey): Answer => {
    const s = data.track?.steps.find((x) => x.key === key)?.state;
    return s === "done" ? "yes" : s === "returned" || s === "rejected" ? "no" : "pending";
  };
  const gate = [...(data.history?.history ?? [])].reverse().find((h) => h.trigger_action.startsWith("eligibility_"))?.trigger_action;
  const rows: Array<{ label: string; answer: Answer }> = [
    { label: t("status.check.rules"), answer: gate === "eligibility_passed" ? "yes" : gate === "eligibility_failed" ? "no" : "pending" },
    { label: t("status.check.institute"), answer: step("INSTITUTE") },
    { label: t("status.check.district"), answer: step("DISTRICT") },
    { label: t("status.check.state"), answer: step("STATE") },
  ];
  const docs = data.docs;
  const docRows = (docs?.slots ?? []).map((s) => ({
    label: tk(`slot.${s.slot}`, s.slot.replace(/_/g, " ")),
    answer: (s.outcome === "VERIFIED" ? "yes" : s.outcome === "NEEDS_ATTENTION" ? "no" : "pending") as Answer,
    detail: t(documentBadge(s.outcome).key),
  }));
  const table = (caption: string, list: Array<{ label: string; answer: Answer; detail?: string }>) => (
    <table className="vs-table s2-check-table">
      <caption className="vs-sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{t("status.check.item")}</th>
          <th scope="col">{t("status.check.result")}</th>
        </tr>
      </thead>
      <tbody>
        {list.map((r) => (
          <tr key={r.label}>
            <th scope="row">{r.label}</th>
            <td>
              <StatusBadge tone={ANSWER[r.answer].tone} label={r.detail ? `${t(ANSWER[r.answer].key)} · ${r.detail}` : t(ANSWER[r.answer].key)} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <div className="s2-stack">
      {table(t("status.check.officesCaption"), rows)}
      <h3 className="s2-subtitle">{t("status.check.documents")}</h3>
      {!docs ? <p className="muted">{t("status.docsUnavailable")}</p> : docRows.length === 0 ? <p className="muted">{t("docs.noneRequired")}</p> : table(t("status.check.documents"), docRows)}
    </div>
  );
}

/** Who acted, in plain words (never an officer's identity: the history has none). */
function whoKey(action: string, from: string | null): MessageKey {
  if (action.startsWith("eligibility_")) return "milestone.who.system";
  if (action === "resubmit" || action === "withdraw" || from === null) return "milestone.who.you";
  if (action === "disburse") return "milestone.who.ministry";
  if (from === "INO_VERIFIED") return "milestone.who.institute";
  if (from === "DNO_VERIFIED") return "milestone.who.district";
  if (from === "SNO_VERIFIED") return "milestone.who.state";
  return "milestone.who.office";
}

function Milestones({ data }: { data: Loaded }) {
  const { t, tk, formatDate } = useI18n();
  const reasonsOf = useReturnedReasons();
  const gateReasons = useGateReasons();
  const history = data.history?.history ?? [];
  if (!data.history) return <p className="muted">{t("status.historyUnavailable")}</p>;
  if (history.length === 0) return <p className="muted">{t("status.historyEmpty")}</p>;
  const lastReturn = history.map((h) => h.trigger_action).lastIndexOf("mark_defective");
  const currentReasons = reasonsOf(data.deficiencies).join("; ");
  const lastRefusal = history.map((h) => h.trigger_action).lastIndexOf("eligibility_failed");
  const refusal = data.deficiencies?.gate_refusal;
  const remark = (action: string, index: number): string => {
    if (action === "mark_defective") return index === lastReturn && currentReasons ? currentReasons : t("milestone.remark.returned");
    if (action === "reject") return t("milestone.remark.rejected");
    if (action === "eligibility_failed") return index === lastRefusal && refusal ? gateReasons(refusal).map((r) => r.why).join(" ") : t("milestone.remark.gateFailed");
    if (action === "eligibility_indeterminate") return t("milestone.remark.gateReview");
    if (action === "withdraw") return t("milestone.remark.withdrawn");
    return t("milestone.remark.none");
  };
  const rows: Array<{ who: string; when: string; action: string; remark: string }> = history.map((h, i) => ({
    who: t(whoKey(h.trigger_action, h.from_stage)),
    when: formatDate(h.at, true),
    action: tk(`history.action.${h.trigger_action}`, t("milestone.action.other")),
    remark: remark(h.trigger_action, i),
  }));
  return (
    <div className="s2-table-wrap">
      <table className="vs-table s2-milestones">
        <caption className="vs-sr-only">{t("status.acc.milestones")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("milestone.who")}</th>
            <th scope="col">{t("milestone.when")}</th>
            <th scope="col">{t("milestone.action")}</th>
            <th scope="col">{t("milestone.remark")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td data-label={t("milestone.who")}>{r.who}</td>
              <td data-label={t("milestone.when")}>{r.when}</td>
              <td data-label={t("milestone.action")}>{r.action}</td>
              <td data-label={t("milestone.remark")}>{r.remark}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const PAY_STATUS: Record<string, { tone: StatusTone; key: MessageKey }> = {
  SUCCESS: { tone: "green", key: "pay.status.SUCCESS" },
  PROCESSING: { tone: "blue", key: "pay.status.PROCESSING" },
  PENDING: { tone: "amber", key: "pay.status.PENDING" },
  FAILED: { tone: "red", key: "pay.status.FAILED" },
};

function Payments({ payments, app }: { payments: Disbursement[] | null; app: Application }) {
  const { t, tk, formatDate, formatAmount } = useI18n();
  if (payments === null) return <p className="muted">{t("status.paymentsUnavailable")}</p>;
  if (payments.length === 0) {
    const text: MessageKey = app.current_stage === "MINISTRY_APPROVED" ? "status.paymentsNoneYet" : "status.paymentsAfterSelection";
    return <p className="muted">{t(text)}</p>;
  }
  return (
    <div className="s2-table-wrap">
      <table className="vs-table s2-payments">
        <caption className="vs-sr-only">{t("status.acc.payment")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("pay.instalment")}</th>
            <th scope="col">{t("pay.date")}</th>
            <th scope="col" className="num">{t("pay.amount")}</th>
            <th scope="col">{t("pay.status")}</th>
            <th scope="col">{t("pay.reference")}</th>
          </tr>
        </thead>
        <tbody>
          {payments.map((p) => {
            const s = PAY_STATUS[p.status] ?? { tone: "grey" as const, key: "pay.status.other" as MessageKey };
            const amount = Number(p.amount);
            return (
              <tr key={p.id}>
                <td data-label={t("pay.instalment")}>{t("pay.instalmentN", { n: p.installment_no })}</td>
                <td data-label={t("pay.date")}>{formatDate(p.disbursed_at ?? p.scheduled_date) || t("apps.notYet")}</td>
                <td data-label={t("pay.amount")} className="num">{Number.isFinite(amount) ? formatAmount(amount) : t("status.notListed")}</td>
                <td data-label={t("pay.status")}>
                  <div>
                    <StatusBadge tone={s.tone} label={t(s.key)} />
                    {p.status === "FAILED" && <p className="s2-pay-note">{tk(`pay.fail.${p.failure_reason}`, t("pay.fail.other"))} {t("pay.failedNote")}</p>}
                  </div>
                </td>
                <td data-label={t("pay.reference")}>{p.utr_number ?? t("status.notListed")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AmountReceived({ payments }: { payments: Disbursement[] | null }) {
  const { t, formatAmount } = useI18n();
  if (payments === null) return <p className="muted">{t("status.paymentsUnavailable")}</p>;
  const paid = payments.filter((p) => p.status === "SUCCESS" && p.currency === "INR");
  const total = paid.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const scheduled = payments.filter((p) => p.status !== "SUCCESS" && p.status !== "FAILED" && p.currency === "INR").reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const Row = ({ label, value }: { label: string; value: ReactNode }) => (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
  return (
    <dl className="vs-kv s2-amount">
      <Row label={t("pay.received")} value={<strong>{formatAmount(total)}</strong>} />
      <Row label={t("pay.receivedCount")} value={t("pay.instalmentsN", { n: paid.length })} />
      <Row label={t("pay.scheduled")} value={formatAmount(scheduled)} />
    </dl>
  );
}
