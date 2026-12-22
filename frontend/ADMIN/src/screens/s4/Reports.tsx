import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { ActiveScheme, AmountRow, DistrictRow, MaskedCount, SchemeReportRow } from "../../api/responses";
import { useI18n } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import { EmptyState, ErrorState, HelpTip, LoadingState, Notice, PageGuide, PageHeading, useSubmitOnce, WhyLine } from "../../shared";
import { countValue, saveBlob } from "./common";

type View = "district" | "scheme" | "amount";
const VIEWS: View[] = ["district", "scheme", "amount"];
const API_VIEW: Record<View, ep.AnalyticsName> = { district: "jurisdiction", scheme: "schemes", amount: "disbursements" };

function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}

/**
 * Reports: district-wise and scheme-wise counts, and amounts, from the
 * analytics views (read only, the caller's own area). Small counts come back
 * masked ("<5") to protect privacy; they are shown as such, never guessed.
 */
export default function ReportsScreen() {
  const i18n = useI18n();
  const { t, tk, formatNumber } = i18n;
  const [params, setParams] = useSearchParams();
  const view: View = (VIEWS as string[]).includes(params.get("view") ?? "") ? (params.get("view") as View) : "district";
  const today = new Date();
  const from = params.get("from") ?? isoDay(new Date(today.getTime() - 364 * 864e5));
  const to = params.get("to") ?? isoDay(new Date(today.getTime() + 864e5));
  const scheme = params.get("scheme") ?? "";
  const query = useMemo(() => ({ from, to, scheme: scheme || undefined }), [from, to, scheme]);
  const [schemes, setSchemes] = useState<ActiveScheme[]>([]);
  const [data, setData] = useState<{ view: View; rows: unknown } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  const [exportError, setExportError] = useState<unknown>(null);

  useEffect(() => {
    ep.listActiveSchemes().then((r) => setSchemes(r.schemes), () => setSchemes([]));
  }, []);
  useEffect(() => {
    let live = true;
    setError(null);
    setData(null);
    ep.getAnalytics(API_VIEW[view], query).then(
      (d) => live && setData({ view, rows: view === "district" ? d.rows : view === "scheme" ? d.schemes : { scheduled: d.scheduled, by_status: d.by_status, state: d.handled_by_state } }),
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [view, query, tick]);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };
  const doExport = useSubmitOnce(async (format: "csv" | "xlsx") => {
    setExportError(null);
    try {
      saveBlob(await ep.exportAnalytics(API_VIEW[view], format, query), `report-${view}-${from}-to-${to}.${format}`);
    } catch (e) {
      setExportError(e);
    }
  });
  const show = (v: MaskedCount) => (typeof v === "number" ? formatNumber(v) : v === null ? "–" : tk(`rp.mask.${v}`, v));
  const money = (v: MaskedCount) => (typeof v === "number" ? `₹${formatNumber(v)}` : show(v));

  return (
    <div className="screen-o3">
      <PageHeading title={t("rp.title")} lead={t("rp.lead")} />
      <PageGuide purpose={t("rp.guide.purpose")} canDo={[t("rp.guide.do1"), t("rp.guide.do2"), t("rp.guide.do3")]} next={t("rp.guide.next")} />
      <nav className="o3-segments" aria-label={t("rp.views")}>
        {VIEWS.map((v) => (
          <button key={v} type="button" className={`vs-btn vs-btn-sm ${v === view ? "vs-btn-primary" : "vs-btn-secondary"}`} aria-pressed={v === view} onClick={() => set({ view: v })}>
            {t(`rp.view.${v}`)}
          </button>
        ))}
      </nav>
      <div className="o3-filters">
        <label className="vs-field">
          <span className="vs-label">{t("rp.from")}</span>
          <input className="vs-input" type="date" value={from} onChange={(e) => set({ from: e.target.value || null })} />
        </label>
        <label className="vs-field">
          <span className="vs-label">{t("rp.to")}</span>
          <input className="vs-input" type="date" value={to} onChange={(e) => set({ to: e.target.value || null })} />
        </label>
        <label className="vs-field">
          <span className="vs-label">{t("aw.scheme")}</span>
          <select className="vs-select" value={scheme} onChange={(e) => set({ scheme: e.target.value || null })}>
            <option value="">{t("rp.allSchemes")}</option>
            {schemes.map((s) => (
              <option key={s.scheme_code} value={s.scheme_code}>
                {s.scheme_name}
              </option>
            ))}
          </select>
        </label>
        <div className="o3-actions o3-export">
          <button type="button" className="vs-btn vs-btn-secondary" disabled={doExport.pending} onClick={() => void doExport.run("csv")}>
            {t("o.export")}
          </button>
          <button type="button" className="vs-btn vs-btn-secondary" disabled={doExport.pending} onClick={() => void doExport.run("xlsx")}>
            {t("rp.exportXlsx")}
          </button>
        </div>
      </div>
      <WhyLine>{t("rp.window")}</WhyLine>
      {exportError != null && <Notice tone="red" title={t("o.failed")}>{errorText(exportError, i18n)}</Notice>}

      {error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={() => setTick((n) => n + 1)} />
      ) : !data || data.view !== view ? (
        <LoadingState />
      ) : view === "district" ? (
        <DistrictView rows={data.rows as DistrictRow[]} />
      ) : view === "scheme" ? (
        <SchemeView rows={data.rows as SchemeReportRow[]} />
      ) : (
        <AmountView data={data.rows as { scheduled: AmountRow[]; by_status: AmountRow[]; state: AmountRow[] }} />
      )}
      <p className="o3-sub">
        {t("rp.privacy")}
        <HelpTip term={t("rp.maskTerm")}>{t("tip.mask")}</HelpTip> <Link to="/analytics">{t("rp.more")}</Link>
      </p>
    </div>
  );

  function Bars({ items }: { items: Array<{ label: string; value: MaskedCount; text: string }> }) {
    const max = Math.max(1, ...items.map((i) => countValue(i.value) ?? 0));
    return (
      <ul className="o3-bars" aria-hidden="true">
        {items.map((i) => (
          <li key={i.label}>
            <span className="o3-bar-label">{i.label}</span>
            <span className="o3-bar-track">
              <span className={`o3-bar-fill${countValue(i.value) === null ? " is-masked" : ""}`} style={{ width: `${countValue(i.value) === null ? 4 : Math.max(2, ((countValue(i.value) ?? 0) / max) * 100)}%` }} />
            </span>
            <span className="o3-bar-value">{i.text}</span>
          </li>
        ))}
      </ul>
    );
  }

  function DistrictView({ rows }: { rows: DistrictRow[] }) {
    if (rows.length === 0) return <EmptyState icon="globe" title={t("rp.empty")} text={t("rp.emptyText")} />;
    return (
      <section className="vs-card">
        <h2 className="o3-h2">{t("rp.view.district")}</h2>
        <p className="o3-sub">{t("rp.district.chart")}</p>
        <Bars items={rows.map((r) => ({ label: r.district, value: r.applications, text: show(r.applications) }))} />
        <div className="o3-table-wrap">
          <table className="vs-table o3-table">
            <caption className="vs-sr-only">{t("rp.view.district")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("rp.col.district")}</th>
                <th scope="col">{t("rp.col.applications")}</th>
                <th scope="col">{t("rp.col.review")}</th>
                <th scope="col">{t("rp.col.approved")}</th>
                <th scope="col">{t("rp.col.selected")}</th>
                <th scope="col">{t("rp.col.rejected")}</th>
                <th scope="col">{t("rp.col.paid")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.state}-${r.district}`}>
                  <th scope="row" data-label={t("rp.col.district")}>
                    <div>
                      {r.district}
                      <span className="o3-sub">{r.state}</span>
                    </div>
                  </th>
                  <td data-label={t("rp.col.applications")}>{show(r.applications)}</td>
                  <td data-label={t("rp.col.review")}>{show(r.under_review)}</td>
                  <td data-label={t("rp.col.approved")}>{show(r.approved)}</td>
                  <td data-label={t("rp.col.selected")}>{show(r.selected)}</td>
                  <td data-label={t("rp.col.rejected")}>{show(r.rejected)}</td>
                  <td data-label={t("rp.col.paid")}>{money(r.paid_amount_inr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  function SchemeView({ rows }: { rows: SchemeReportRow[] }) {
    if (rows.length === 0) return <EmptyState icon="file" title={t("rp.empty")} text={t("rp.emptyText")} />;
    const name = (code: string) => schemes.find((s) => s.scheme_code === code)?.scheme_name ?? code;
    return (
      <section className="vs-card">
        <h2 className="o3-h2">{t("rp.view.scheme")}</h2>
        <p className="o3-sub">{t("rp.scheme.chart")}</p>
        <Bars items={rows.map((r) => ({ label: `${name(r.scheme_code)} · ${r.academic_year}`, value: r.applications, text: show(r.applications) }))} />
        <div className="o3-table-wrap">
          <table className="vs-table o3-table">
            <caption className="vs-sr-only">{t("rp.view.scheme")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("aw.scheme")}</th>
                <th scope="col">{t("rp.col.applications")}</th>
                <th scope="col">{t("rp.col.review")}</th>
                <th scope="col">{t("rp.col.approved")}</th>
                <th scope="col">{t("rp.col.selected")}</th>
                <th scope="col">{t("rp.col.rejected")}</th>
                <th scope="col">{t("rp.col.held")}</th>
                <th scope="col">
                  {t("rp.col.paidBy")}
                  <HelpTip term={t("rp.col.paidBy")}>{t("tip.paidBy")}</HelpTip>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.scheme_code}-${r.academic_year}`}>
                  <th scope="row" data-label={t("aw.scheme")}>
                    <div>
                      {name(r.scheme_code)}
                      <span className="o3-sub">{r.academic_year}</span>
                    </div>
                  </th>
                  <td data-label={t("rp.col.applications")}>{show(r.applications)}</td>
                  <td data-label={t("rp.col.review")}>{show(r.under_review)}</td>
                  <td data-label={t("rp.col.approved")}>{show(r.approved)}</td>
                  <td data-label={t("rp.col.selected")}>{show(r.selected)}</td>
                  <td data-label={t("rp.col.rejected")}>{show(r.rejected)}</td>
                  <td data-label={t("rp.col.held")}>{show(r.held)}</td>
                  <td data-label={t("rp.col.paidBy")}>{tk(`rp.mode.${r.disbursement_mode}`, r.disbursement_mode)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  function AmountView({ data }: { data: { scheduled: AmountRow[]; by_status: AmountRow[]; state: AmountRow[] } }) {
    const name = (code: string) => schemes.find((s) => s.scheme_code === code)?.scheme_name ?? code;
    if (data.scheduled.length === 0 && data.state.length === 0) return <EmptyState icon="rupee" title={t("rp.empty")} text={t("rp.amount.emptyText")} />;
    return (
      <section className="vs-card">
        <h2 className="o3-h2">{t("rp.view.amount")}</h2>
        <p className="o3-sub">{t("rp.amount.chart")}</p>
        <Bars items={data.scheduled.map((r) => ({ label: name(r.scheme_code), value: r.amount, text: money(r.amount) }))} />
        <div className="o3-table-wrap">
          <table className="vs-table o3-table">
            <caption className="vs-sr-only">{t("rp.view.amount")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("aw.scheme")}</th>
                <th scope="col">{t("aw.col.payStatus")}</th>
                <th scope="col">{t("rp.col.students")}</th>
                <th scope="col">{t("rp.col.instalments")}</th>
                <th scope="col">{t("aw.col.amount")}</th>
              </tr>
            </thead>
            <tbody>
              {data.by_status.map((r, i) => (
                <tr key={`${r.scheme_code}-${r.status}-${i}`}>
                  <th scope="row" data-label={t("aw.scheme")}>{name(r.scheme_code)}</th>
                  <td data-label={t("aw.col.payStatus")}>{tk(`aw.pay.${r.status}`, r.status ?? "")}</td>
                  <td data-label={t("rp.col.students")}>{show(r.applications)}</td>
                  <td data-label={t("rp.col.instalments")}>{show(r.instalments)}</td>
                  <td data-label={t("aw.col.amount")}>{money(r.amount)}</td>
                </tr>
              ))}
              {data.state.map((r, i) => (
                <tr key={`state-${r.scheme_code}-${i}`}>
                  <th scope="row" data-label={t("aw.scheme")}>{name(r.scheme_code)}</th>
                  <td data-label={t("aw.col.payStatus")}>{t("rp.mode.FORWARDED_TO_STATE")}</td>
                  <td data-label={t("rp.col.students")}>{show(r.applications)}</td>
                  <td data-label={t("rp.col.instalments")}>–</td>
                  <td data-label={t("aw.col.amount")}>{t("rp.amount.byState")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }
}
