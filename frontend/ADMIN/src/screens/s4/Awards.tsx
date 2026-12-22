import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { ActiveScheme, Disbursement, RunSelectionResult, SelectionList, SelectionPage, SelectionRow } from "../../api/responses";
import { useAuth } from "../../auth/AuthProvider";
import { can } from "../../auth/permissions";
import { useI18n, type I18n } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  HelpTip,
  LoadingState,
  Notice,
  PageGuide,
  PageHeading,
  StatusBadge,
  StepGuide,
  Stepper,
  WhyLine,
  type StatusTone,
} from "../../shared";
import { downloadCsv } from "../officer/common";
import { conflictReason, eachLimited, nearbyYears, plainCode } from "./common";

const STEP_COUNT = 5;
const SEL_TONE: Record<string, StatusTone> = { PROVISIONAL: "amber", CONFIRMED: "green", WAITLISTED: "blue", WITHDRAWN: "grey" };
const PAY_TONE: Record<string, StatusTone> = {
  PENDING: "grey",
  PROCESSING: "amber",
  SUCCESS: "green",
  PAID: "green",
  FAILED: "red",
  REFUNDED: "grey",
  HELD_BY_FRAUD_REVIEW: "red",
};

/** Today's date in India, as the API compares it with an instalment's date. */
const todayInIndia = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const isDue = (d: Disbursement) => !!d.scheduled_date && d.scheduled_date.slice(0, 10) <= todayInIndia();
/** Never sent, or refused by the bank: both can be sent (again) once due. */
const isUnpaid = (d: Disbursement) => d.status === "PENDING" || d.status === "FAILED";
/** The one instalment to send next for a student: the earliest that is due. */
const nextDue = (all: Disbursement[]) => all.filter((d) => isUnpaid(d) && isDue(d)).sort((a, b) => a.installment_no - b.installment_no)[0];

interface Outcome {
  done: number;
  skipped: Array<{ no: string; why: string }>;
  ref?: string;
}

/**
 * Awards & Payments: one scheme and academic year at a time, as five steps.
 * Run selection, review the merit list, sanction, start payment, follow payment
 * status. Only the Ministry can act (the API's rule); everyone else reads.
 */
export default function AwardsScreen() {
  const i18n = useI18n();
  const { t, tk, formatDate, formatNumber } = i18n;
  const { me } = useAuth();
  const ministry = can(me?.role, "selection.ministry");
  const [params, setParams] = useSearchParams();
  const scheme = params.get("scheme") ?? "";
  const year = params.get("year") ?? "";
  const step = Math.min(Math.max(Number(params.get("step")) || 0, 0), STEP_COUNT - 1);

  const [schemes, setSchemes] = useState<ActiveScheme[]>([]);
  const [modes, setModes] = useState<Record<string, string>>({});
  const [lists, setLists] = useState<SelectionList[]>([]);
  const [data, setData] = useState<SelectionPage | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    ep.listActiveSchemes().then((r) => setSchemes(r.schemes), () => setSchemes([]));
    ep.listSchemes().then((r) => setModes(Object.fromEntries(r.schemes.map((s) => [s.code, s.disbursement_mode]))), () => setModes({}));
    ep.listSelectionLists().then((r) => setLists(r.lists), () => setLists([]));
  }, [tick]);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v === null || v === "" ? next.delete(k) : next.set(k, v));
    setParams(next, { replace: true });
  };

  useEffect(() => {
    if (!scheme || !year) return setData(null);
    let live = true;
    setError(null);
    ep.listSelections(scheme, year).then(
      (d) => live && setData(d),
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [scheme, year, tick]);

  const reload = () => setTick((n) => n + 1);
  const list = lists.find((l) => l.scheme_code === scheme && l.academic_year === year) ?? null;
  const schemeCodes = useMemo(() => [...new Set([...schemes.map((s) => s.scheme_code), ...lists.map((l) => l.scheme_code)])].sort(), [schemes, lists]);
  const years = useMemo(() => [...new Set([...nearbyYears(), ...lists.map((l) => l.academic_year)])].sort(), [lists]);
  const schemeName = (code: string) => schemes.find((s) => s.scheme_code === code)?.scheme_name ?? code;
  const steps = [t("aw.step.run"), t("aw.step.merit"), t("aw.step.sanction"), t("aw.step.pay"), t("aw.step.status")];

  return (
    <div className="screen-o3">
      <PageHeading title={t("aw.title")} lead={t("aw.lead")} />
      <PageGuide
        purpose={t("aw.guide.purpose")}
        canDo={[t("aw.guide.do1"), t("aw.guide.do2"), t("aw.guide.do3")]}
        next={ministry ? t("aw.guide.nextMinistry") : t("aw.guide.nextRead")}
      />

      <form className="o3-filters" onSubmit={(e) => e.preventDefault()} aria-label={t("aw.pick")}>
        <label className="vs-field">
          <span className="vs-label">{t("aw.scheme")}</span>
          <select className="vs-select" value={scheme} onChange={(e) => set({ scheme: e.target.value, step: null })}>
            <option value="">{t("aw.choose")}</option>
            {schemeCodes.map((c) => (
              <option key={c} value={c}>
                {schemeName(c)}
              </option>
            ))}
          </select>
        </label>
        <label className="vs-field">
          <span className="vs-label">{t("aw.year")}</span>
          <select className="vs-select" value={year} onChange={(e) => set({ year: e.target.value, step: null })}>
            <option value="">{t("aw.choose")}</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      </form>

      {!scheme || !year ? (
        <EmptyState icon="graduation" title={t("aw.pickTitle")} text={t("aw.pickText")} />
      ) : error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={reload} />
      ) : !data || data.scheme !== scheme || data.academic_year !== year ? (
        <LoadingState />
      ) : (
        <>
          <Stepper steps={steps} current={step} onSelect={(i) => set({ step: String(i) })} />
          <nav className="o3-segments" aria-label={t("aw.jump")}>
            {steps.map((s, i) => (
              <button key={s} type="button" className={`vs-btn vs-btn-sm ${i === step ? "vs-btn-primary" : "vs-btn-secondary"}`} aria-current={i === step ? "step" : undefined} onClick={() => set({ step: String(i) })}>
                {i + 1}. {s}
              </button>
            ))}
          </nav>
          {step === 0 && <RunStep scheme={scheme} year={year} data={data} ministry={ministry} onDone={reload} />}
          {step === 1 && <MeritStep data={data} list={list} />}
          {step === 2 && <SanctionStep data={data} list={list} ministry={ministry} onDone={reload} />}
          {(step === 3 || step === 4) && <PaymentSteps key={`${scheme}-${year}-${data.total}-${step}`} data={data} ministry={ministry} statePaid={modes[scheme] === "FORWARDED_TO_STATE"} which={step === 3 ? "pay" : "status"} onDone={reload} />}
          <div className="o3-two">
            <Notice tone="amber" title={t("aw.hold.title")}>
              {t("aw.hold.text")} <Link to="/applications?held=true">{t("aw.hold.link")}</Link>
            </Notice>
            <Notice tone="blue" title={t("aw.renewal.title")}>
              {t("aw.renewal.text")} {can(me?.role, "module.renewals") && <Link to="/renewals">{t("aw.renewal.link")}</Link>}
            </Notice>
          </div>
        </>
      )}
    </div>
  );

}

// ------------------------------------------------------------ steps

function RunStep({ scheme, year, data, ministry, onDone }: { scheme: string; year: string; data: SelectionPage; ministry: boolean; onDone: () => void }) {
  const i18n = useI18n();
  const { t, tk, formatDate, formatNumber } = i18n;
  const [preview, setPreview] = useState<RunSelectionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [open, setOpen] = useState(false);
  const ran = data.total > 0;
  const doPreview = async () => {
    setBusy(true);
    setErr(null);
    try {
      setPreview(await ep.runSelection(scheme, year, true));
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="vs-card o3-step" aria-labelledby="aw-run">
      <h2 id="aw-run" className="vs-sr-only">{t("aw.step.run")}</h2>
      <StepGuide step={1} total={STEP_COUNT} title={t("aw.step.run")} text={t("aw.run.text")} checks={[t("aw.run.check1"), t("aw.run.check2"), t("aw.run.check3")]} />
      {ran ? (
        <Notice tone="green" title={t("aw.run.doneTitle")}>
          {t("aw.run.doneText", { n: data.total })}
        </Notice>
      ) : (
        <>
          <div className="o3-actions">
            <button type="button" className="vs-btn vs-btn-secondary" disabled={busy} onClick={doPreview}>
              {busy ? t("o.working") : t("aw.run.preview")}
            </button>
            {ministry && (
              <button type="button" className="vs-btn vs-btn-primary" disabled={!preview || preview.selected.length === 0} onClick={() => setOpen(true)}>
                {t("aw.run.go")}
              </button>
            )}
          </div>
          {!ministry && <WhyLine>{t("aw.onlyMinistry")}</WhyLine>}
          {ministry && !preview && <WhyLine>{t("aw.run.previewFirst")}</WhyLine>}
          {err != null && <Notice tone="red" title={t("o.failed")}>{errorText(err, i18n)}</Notice>}
          {preview && (
            <Notice tone={preview.selected.length ? "blue" : "amber"} title={t("aw.run.previewTitle")}>
              <ul className="o3-plain">
                <li>{t("aw.run.wouldSelect", { n: preview.selected.length })}</li>
                <li>{t("aw.run.wouldSkip", { n: preview.not_selected.length })}</li>
                <li>{t("aw.run.held", { n: preview.held.length })}</li>
              </ul>
              {preview.selected.length === 0 && <WhyLine tone="amber">{t("aw.run.none")}</WhyLine>}
            </Notice>
          )}
        </>
      )}
      <ConfirmDialog
        open={open}
        title={t("aw.run.confirmTitle")}
        confirmLabel={t("aw.run.go")}
        errorText={(e) => errorText(e, i18n)}
        onCancel={() => setOpen(false)}
        onConfirm={async () => {
          await ep.runSelection(scheme, year, false);
          setOpen(false);
          onDone();
        }}
      >
        <p>{t("aw.run.confirmText", { n: preview?.selected.length ?? 0 })}</p>
      </ConfirmDialog>
    </section>
  );
}

function MeritStep({ data, list }: { data: SelectionPage; list: SelectionList | null }) {
  const i18n = useI18n();
  const { t, tk, formatDate, formatNumber } = i18n;
  const rows = data.selections;
  const exportCsv = () =>
    downloadCsv(`merit-list-${data.scheme}-${data.academic_year}.csv`, [t("aw.col.rank"), t("o.col.number"), t("aw.col.category"), t("aw.col.score"), t("aw.col.status")], rows.map((r) => [String(r.merit_rank ?? ""), r.application_no, r.vertical_category ? tk(`studio.pool.${r.vertical_category}`, r.vertical_category) : "", scoreText(r, i18n), tk(`aw.sel.${r.selection_status}`, r.selection_status)]));
  return (
    <section className="vs-card o3-step">
      <StepGuide step={2} total={STEP_COUNT} title={t("aw.step.merit")} text={t("aw.merit.text")} checks={[t("aw.merit.check1"), t("aw.merit.check2")]} />
      {list && (
        <Notice tone={list.status === "FINAL_PUBLISHED" ? "green" : "amber"} title={t("aw.list.status", { status: tk(`aw.list.${list.status}`, list.status) })}>
          {tk(`aw.listWhy.${list.status}`, "")} <Link to="/selection">{t("aw.list.open")}</Link>
        </Notice>
      )}
      {rows.length === 0 ? (
        <EmptyState icon="users" title={t("aw.merit.empty")} text={t("aw.merit.emptyText")} />
      ) : (
        <>
          <div className="o3-toolbar">
            <p>{t("aw.merit.count", { n: data.total })}</p>
            <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" onClick={exportCsv}>
              {t("o.export")}
            </button>
          </div>
          <div className="o3-table-wrap">
            <table className="vs-table o3-table">
              <caption className="vs-sr-only">{t("aw.step.merit")}</caption>
              <thead>
                <tr>
                  <th scope="col">
                    {t("aw.col.rank")}
                    <HelpTip term={t("aw.col.rank")}>{t("tip.rank")}</HelpTip>
                  </th>
                  <th scope="col">{t("o.col.number")}</th>
                  <th scope="col">
                    {t("aw.col.category")}
                    <HelpTip term={t("aw.col.category")}>{t("tip.category")}</HelpTip>
                  </th>
                  <th scope="col">{t("aw.col.score")}</th>
                  <th scope="col">
                    {t("aw.col.status")}
                    <HelpTip term={t("aw.sel.PROVISIONAL")}>{t("tip.provisional")}</HelpTip>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.selection_id}>
                    <td data-label={t("aw.col.rank")}>{r.merit_rank ?? t("aw.noRank")}</td>
                    <td data-label={t("o.col.number")}>
                      <Link to={`/applications/${encodeURIComponent(r.application_id)}`} className="o3-app-link">
                        {r.application_no}
                      </Link>
                    </td>
                    <td data-label={t("aw.col.category")}>{r.vertical_category ? tk(`studio.pool.${r.vertical_category}`, r.vertical_category) : "–"}</td>
                    <td data-label={t("aw.col.score")}>{scoreText(r, i18n)}</td>
                    <td data-label={t("aw.col.status")}>
                      <StatusBadge tone={SEL_TONE[r.selection_status] ?? "grey"} label={tk(`aw.sel.${r.selection_status}`, r.selection_status)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.some((r) => r.merit_rank === null) && <WhyLine>{t("aw.merit.noRankWhy")}</WhyLine>}
        </>
      )}
    </section>
  );
}

function scoreText(r: SelectionRow, i18n: I18n): string {
  const { t, formatNumber } = i18n;
  if (!r.score || r.score.score_value === null) return t("aw.noScore");
  return `${formatNumber(Number(r.score.score_value))}`;
}

function SanctionStep({ data, list, ministry, onDone }: { data: SelectionPage; list: SelectionList | null; ministry: boolean; onDone: () => void }) {
  const i18n = useI18n();
  const { t, tk, formatDate, formatNumber } = i18n;
  const pending = data.selections.filter((r) => r.selection_status === "PROVISIONAL");
  const done = data.selections.filter((r) => r.selection_status === "CONFIRMED");
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<Outcome | null>(null);
  const finalPublished = list?.status === "FINAL_PUBLISHED";
  const windowOpen = !!list && !list.window_closed_at && !!list.window_closes_at && Date.parse(list.window_closes_at) > Date.now();
  const blockedWhy = !finalPublished ? t("aw.sanction.needFinal") : pending.length === 0 ? t("aw.sanction.nothing") : null;
  const run = async (reason: string) => {
    const res = await eachLimited(pending, 3, async (r) => {
      try {
        await ep.confirmSelection(r.selection_id, windowOpen ? reason : undefined);
      } catch (e) {
        if (conflictReason(e) !== "not_provisional") throw e;
      }
      try {
        await ep.generateSanctionOrder(r.selection_id);
      } catch (e) {
        if (conflictReason(e) !== "sanction_order_exists") throw e;
      }
    });
    setResult({
      done: res.filter((x) => x.ok).length,
      skipped: res.filter((x) => !x.ok).map((x) => ({ no: x.item.application_no, why: errorText(x.error, i18n) })),
    });
    setOpen(false);
    onDone();
  };
  return (
    <section className="vs-card o3-step">
      <StepGuide step={3} total={STEP_COUNT} title={t("aw.step.sanction")} text={t("aw.sanction.text")} checks={[t("aw.sanction.check1"), t("aw.sanction.check2"), t("aw.sanction.check3")]} />
      <p className="o3-kpis">
        <span>
          <strong>{pending.length}</strong> {t("aw.sanction.waiting")}
        </span>
        <span>
          <strong>{done.length}</strong> {t("aw.sanction.done")}
          <HelpTip term={t("aw.sanction.term")}>{t("tip.sanction")}</HelpTip>
        </span>
      </p>
      {result && <OutcomeNotice result={result} okKey="aw.sanction.result" />}
      <div className="o3-actions">
        {ministry && (
          <button type="button" className="vs-btn vs-btn-primary" disabled={!!blockedWhy} onClick={() => setOpen(true)}>
            {t("aw.sanction.go", { n: pending.length })}
          </button>
        )}
        <button type="button" className="vs-btn vs-btn-secondary" disabled={data.selections.length === 0} onClick={() => downloadCsv(`sanction-${data.scheme}-${data.academic_year}.csv`, [t("o.col.number"), t("aw.col.status"), t("aw.col.confirmed")], data.selections.map((r) => [r.application_no, tk(`aw.sel.${r.selection_status}`, r.selection_status), r.confirmed_at ? formatDate(r.confirmed_at) : ""]))}>
          {t("o.export")}
        </button>
      </div>
      {!ministry ? <WhyLine>{t("aw.onlyMinistry")}</WhyLine> : blockedWhy && <WhyLine tone="amber">{blockedWhy}</WhyLine>}
      <ConfirmDialog
        open={open}
        title={t("aw.sanction.confirmTitle")}
        confirmLabel={t("aw.sanction.go", { n: pending.length })}
        reason={windowOpen ? { label: t("aw.sanction.reason"), minLength: 10 } : undefined}
        errorText={(e) => errorText(e, i18n)}
        onCancel={() => setOpen(false)}
        onConfirm={run}
      >
        <p>{t("aw.sanction.confirmText", { n: pending.length })}</p>
        {windowOpen && <WhyLine tone="amber">{t("aw.sanction.windowOpen")}</WhyLine>}
      </ConfirmDialog>
    </section>
  );
}

function PaymentSteps({ data, ministry, statePaid, which, onDone }: { data: SelectionPage; ministry: boolean; statePaid: boolean; which: "pay" | "status"; onDone: () => void }) {
  const i18n = useI18n();
  const { t, tk, formatDate, formatNumber } = i18n;
  const confirmed = data.selections.filter((r) => r.selection_status === "CONFIRMED");
  const [byApp, setByApp] = useState<Record<string, Disbursement[] | "state" | "error"> | null>(null);
  const [open, setOpen] = useState<null | "pay" | "check">(null);
  const [result, setResult] = useState<Outcome | null>(null);

  const load = useCallback(async () => {
    const res = await eachLimited(confirmed, 4, (r) => ep.listDisbursements(r.application_id));
    const map: Record<string, Disbursement[] | "state" | "error"> = {};
    for (const x of res) map[x.item.application_id] = x.ok ? (x.value as Disbursement[]) : "error";
    setByApp(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  useEffect(() => {
    void load();
  }, [load]);

  if (confirmed.length === 0)
    return (
      <section className="vs-card o3-step">
        <StepGuide step={which === "pay" ? 4 : 5} total={STEP_COUNT} title={which === "pay" ? t("aw.step.pay") : t("aw.step.status")} text={which === "pay" ? t("aw.pay.text") : t("aw.status.text")} />
        <EmptyState icon="rupee" title={t("aw.pay.noneTitle")} text={t("aw.pay.noneText")} />
      </section>
    );
  // The State pays these students itself: there is no instalment here to start or to check.
  if (statePaid)
    return (
      <section className="vs-card o3-step">
        <StepGuide step={which === "pay" ? 4 : 5} total={STEP_COUNT} title={which === "pay" ? t("aw.step.pay") : t("aw.step.status")} text={t("aw.pay.stateText")} />
        <EmptyState icon="rupee" title={t("aw.pay.stateTitle")} text={t("aw.pay.stateBody", { n: confirmed.length })} />
      </section>
    );
  if (!byApp) return <LoadingState />;

  const instalments = confirmed.flatMap((r) => {
    const d = byApp[r.application_id];
    return Array.isArray(d) ? d.map((x) => ({ row: r, d: x })) : [];
  });
  const nextPayable = confirmed
    .map((r) => {
      const d = byApp[r.application_id];
      if (!Array.isArray(d)) return null;
      const p = nextDue(d);
      return p ? { row: r, d: p } : null;
    })
    .filter((x): x is { row: SelectionRow; d: Disbursement } => !!x);
  const unscheduled = confirmed.filter((r) => Array.isArray(byApp[r.application_id]) && (byApp[r.application_id] as Disbursement[]).length === 0);
  const processing = instalments.filter((x) => x.d.status === "PROCESSING");
  const retries = nextPayable.filter((x) => x.d.status === "FAILED").length;
  const nextDate = instalments.filter((x) => isUnpaid(x.d) && !isDue(x.d) && x.d.scheduled_date).map((x) => x.d.scheduled_date as string).sort()[0];

  const pay = async () => {
    const made = await eachLimited(unscheduled, 3, async (r) => {
      try {
        return (await ep.createDisbursements(r.selection_id)) as { disbursement_status?: string };
      } catch (e) {
        if (conflictReason(e) !== "schedule_exists") throw e;
        return {};
      }
    });
    const stateHandled = made.filter((x) => x.ok && x.value?.disbursement_status === "HANDLED_BY_STATE_DBT").length;
    const fresh = await eachLimited(unscheduled, 4, (r) => ep.listDisbursements(r.application_id));
    const firsts = fresh.flatMap((x) => (x.ok ? [nextDue(x.value as Disbursement[])].filter((d) => !!d).map((d) => ({ row: x.item, d })) : []));
    const targets = [...nextPayable, ...firsts];
    const res = await eachLimited(targets, 3, async (x) => {
      try {
        await ep.initiateDisbursement(x.d.id);
      } catch (e) {
        if (conflictReason(e) !== "not_pending") throw e;
      }
    });
    setResult({
      done: res.filter((x) => x.ok).length,
      skipped: [
        ...made.filter((x) => !x.ok).map((x) => ({ no: x.item.application_no, why: errorText(x.error, i18n) })),
        ...res.filter((x) => !x.ok).map((x) => ({ no: x.item.row.application_no, why: errorText(x.error, i18n) })),
        ...(stateHandled ? [{ no: t("aw.pay.stateCount", { n: stateHandled }), why: t("aw.pay.stateWhy") }] : []),
      ],
    });
    setOpen(null);
    await load();
  };
  const check = async () => {
    const res = await eachLimited(processing, 3, (x) => ep.reconcileDisbursement(x.d.id));
    setResult({
      done: res.filter((x) => x.ok).length,
      skipped: res.filter((x) => !x.ok).map((x) => ({ no: x.item.row.application_no, why: errorText(x.error, i18n) })),
    });
    setOpen(null);
    await load();
    onDone();
  };
  const exportCsv = () =>
    downloadCsv(`payments-${data.scheme}-${data.academic_year}.csv`, [t("o.col.number"), t("aw.col.instalment"), t("aw.col.amount"), t("aw.col.scheduled"), t("aw.col.payStatus"), t("aw.col.reference"), t("aw.col.paidOn")], instalments.map(({ row, d }) => [row.application_no, String(d.installment_no), String(d.amount), d.scheduled_date ? formatDate(d.scheduled_date) : "", tk(`aw.pay.${d.status}`, d.status), d.transaction_reference ?? "", d.disbursed_at ? formatDate(d.disbursed_at) : ""]));
  const payCount = nextPayable.length + unscheduled.length;

  return (
    <section className="vs-card o3-step">
      {which === "pay" ? (
        <StepGuide step={4} total={STEP_COUNT} title={t("aw.step.pay")} text={t("aw.pay.text")} checks={[t("aw.pay.check1"), t("aw.pay.check2"), t("aw.pay.check3")]} />
      ) : (
        <StepGuide step={5} total={STEP_COUNT} title={t("aw.step.status")} text={t("aw.status.text")} checks={[t("aw.status.check1"), t("aw.status.check2")]} />
      )}
      {result && <OutcomeNotice result={result} okKey={which === "pay" ? "aw.pay.result" : "aw.status.result"} />}
      <div className="o3-actions">
        {ministry && which === "pay" && (
          <button type="button" className="vs-btn vs-btn-primary" disabled={payCount === 0} onClick={() => setOpen("pay")}>
            {t("aw.pay.go", { n: payCount })}
          </button>
        )}
        {ministry && which === "status" && (
          <button type="button" className="vs-btn vs-btn-primary" disabled={processing.length === 0} onClick={() => setOpen("check")}>
            {t("aw.status.go", { n: processing.length })}
          </button>
        )}
        <button type="button" className="vs-btn vs-btn-secondary" disabled={instalments.length === 0} onClick={exportCsv}>
          {t("o.export")}
        </button>
      </div>
      {!ministry ? (
        <WhyLine>{t("aw.onlyMinistry")}</WhyLine>
      ) : which === "pay" && payCount === 0 ? (
        <WhyLine>{nextDate ? t("aw.pay.notDue", { date: formatDate(nextDate) }) : t("aw.pay.nothing")}</WhyLine>
      ) : which === "pay" && retries > 0 ? (
        <WhyLine tone="amber">{t("aw.pay.retries", { n: retries })}</WhyLine>
      ) : which === "status" && processing.length === 0 ? (
        <WhyLine>{t("aw.status.nothing")}</WhyLine>
      ) : null}
      {instalments.length === 0 ? (
        <EmptyState icon="rupee" title={t("aw.pay.emptyTitle")} text={t("aw.pay.emptyText")} />
      ) : (
        <div className="o3-table-wrap">
          <table className="vs-table o3-table">
            <caption className="vs-sr-only">{t("aw.step.status")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("o.col.number")}</th>
                <th scope="col">
                  {t("aw.col.instalment")}
                  <HelpTip term={t("aw.col.instalment")}>{t("tip.instalment")}</HelpTip>
                </th>
                <th scope="col">{t("aw.col.amount")}</th>
                <th scope="col">{t("aw.col.scheduled")}</th>
                <th scope="col">{t("aw.col.payStatus")}</th>
                <th scope="col">{t("aw.col.reference")}</th>
              </tr>
            </thead>
            <tbody>
              {instalments.map(({ row, d }) => (
                <tr key={d.id}>
                  <td data-label={t("o.col.number")}>
                    <Link to={`/applications/${encodeURIComponent(row.application_id)}`} className="o3-app-link">
                      {row.application_no}
                    </Link>
                  </td>
                  <td data-label={t("aw.col.instalment")}>{d.installment_no}</td>
                  <td data-label={t("aw.col.amount")}>₹{formatNumber(Number(d.amount))}</td>
                  <td data-label={t("aw.col.scheduled")}>{d.scheduled_date ? formatDate(d.scheduled_date) : t("o.none")}</td>
                  <td data-label={t("aw.col.payStatus")}>
                    <div>
                      <StatusBadge tone={PAY_TONE[d.status] ?? "grey"} label={tk(`aw.pay.${d.status}`, d.status)} />
                      <span className="o3-sub">{payWhy(d, i18n)}</span>
                    </div>
                  </td>
                  <td data-label={t("aw.col.reference")}>{d.transaction_reference ?? t("o.none")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        open={open !== null}
        title={open === "check" ? t("aw.status.confirmTitle") : t("aw.pay.confirmTitle")}
        confirmLabel={open === "check" ? t("aw.status.go", { n: processing.length }) : t("aw.pay.go", { n: payCount })}
        errorText={(e) => errorText(e, i18n)}
        onCancel={() => setOpen(null)}
        onConfirm={open === "check" ? check : pay}
      >
        <p>{open === "check" ? t("aw.status.confirmText") : t("aw.pay.confirmText", { n: payCount })}</p>
      </ConfirmDialog>
    </section>
  );
}

/** One line under a payment status: what it means now, with the bank's reason for a refusal. */
function payWhy(d: Disbursement, i18n: I18n): string {
  const { t, tk } = i18n;
  if (d.status === "FAILED") {
    const why = d.failure_reason ? tk(`payFail.${d.failure_reason}`, plainCode(d.failure_reason)) : t("payFail.unknown");
    return `${why} ${t("aw.payWhy.FAILED")}`;
  }
  if (d.status === "PENDING" && !isDue(d)) return t("aw.payWhy.notDue");
  return tk(`aw.payWhy.${d.status}`, "");
}

function OutcomeNotice({ result, okKey }: { result: Outcome; okKey: "aw.sanction.result" | "aw.pay.result" | "aw.status.result" }) {
  const i18n = useI18n();
  const { t, tk, formatDate, formatNumber } = i18n;
  return (
    <Notice tone={result.skipped.length ? "amber" : "green"} title={t(okKey, { done: result.done, skipped: result.skipped.length })}>
      {result.skipped.length > 0 && (
        <ul className="o3-skips">
          {result.skipped.map((s, i) => (
            <li key={i}>
              <strong>{s.no}</strong>: {s.why}
            </li>
          ))}
        </ul>
      )}
    </Notice>
  );
}

