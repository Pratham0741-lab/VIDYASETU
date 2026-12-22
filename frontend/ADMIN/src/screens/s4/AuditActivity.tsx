import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { AuditEvent, AuditEventsPage, AuditVerifyReport } from "../../api/responses";
import type { AuditEventsQuery } from "../../api/types";
import { useI18n, type I18n } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import { EmptyState, ErrorState, HelpTip, LoadingState, Notice, PageGuide, PageHeading, StatusBadge, useSubmitOnce, VsIcon, WhyLine } from "../../shared";
import { downloadCsv } from "../officer/common";

const PAGE_SIZE = 25;
const ROLES = ["MINISTRY_OFFICER", "STATE_NODAL_OFFICER", "DISTRICT_NODAL_OFFICER", "INSTITUTE_NODAL_OFFICER", "COMMITTEE", "APPLICANT", "SUPER_ADMIN", "AUDITOR"];
const KEYS = ["from", "to", "area", "action", "actor_role", "application_no"] as const;

/** One plain sentence for an audit row: who did what to which kind of record. */
export function describe(e: AuditEvent, i18n: I18n): string {
  const { t, tk } = i18n;
  const d = e.detail;
  const stage = (s: string) => tk(`stage.${s}`, s);
  if (e.area === "workflow_transitions" && d.to_stage)
    return d.from_stage ? t("au.say.move", { from: stage(d.from_stage), to: stage(d.to_stage) }) : t("au.say.start", { to: stage(d.to_stage) });
  const what = tk(`au.area.${e.area}`, e.area.replace(/_/g, " "));
  const verb = tk(`au.verb.${e.action}`, e.action);
  const status = d.status ?? d.verification_status ?? d.selection_status ?? d.current_stage ?? d.decision ?? null;
  return status ? t("au.say.withStatus", { verb, what, status: tk(`au.code.${status}`, status.replace(/_/g, " ").toLowerCase()) }) : t("au.say.plain", { verb, what });
}

/**
 * Audit (Auditor and Super Admin): who did what and when, from the
 * tamper-evident audit log, plus the integrity check. The list never shows
 * personal data: only the kind of record, the action, the actor's role and
 * status codes. Access records (refused access, document views) stay on their
 * own page.
 */
export default function AuditActivityScreen() {
  const i18n = useI18n();
  const { t, tk, formatDate, formatNumber } = i18n;
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get("page")) || 1);
  const query: AuditEventsQuery = { page, page_size: PAGE_SIZE };
  for (const k of KEYS) {
    const v = params.get(k);
    if (v) (query as Record<string, unknown>)[k] = v;
  }
  const key = JSON.stringify(query);
  const [data, setData] = useState<AuditEventsPage | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  const [report, setReport] = useState<AuditVerifyReport | null>(null);
  const [verifyError, setVerifyError] = useState<unknown>(null);
  const verify = useSubmitOnce(async () => {
    setVerifyError(null);
    try {
      setReport(await ep.verifyAuditChain());
    } catch (e) {
      setVerifyError(e);
    }
  });

  useEffect(() => {
    let live = true;
    setError(null);
    ep.listAuditEvents(JSON.parse(key) as AuditEventsQuery).then(
      (d) => live && setData(d),
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [key, tick]);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    if (!("page" in patch)) next.delete("page");
    setParams(next, { replace: true });
  };
  const onSearch = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    set({ application_no: (new FormData(e.currentTarget).get("application_no") as string).trim() || null });
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const exportCsv = () =>
    data &&
    downloadCsv(
      `audit-activity-page-${page}.csv`,
      [t("au.col.when"), t("au.col.what"), t("au.col.who"), t("o.col.number"), t("au.col.seq"), t("au.col.hash")],
      data.items.map((e) => [formatDate(e.created_at, true), describe(e, i18n), e.actor_role ? tk(`role.${e.actor_role}`, e.actor_role) : tk(`au.actor.${e.actor_type ?? "SYSTEM"}`, t("au.actor.SYSTEM")), e.application_no ?? "", e.seq ?? "", e.record_hash]),
    );

  return (
    <div className="screen-o3">
      <PageHeading title={t("au.title")} lead={t("au.lead")} />
      <PageGuide purpose={t("au.guide.purpose")} canDo={[t("au.guide.do1"), t("au.guide.do2"), t("au.guide.do3")]} next={t("au.guide.next")} />

      <section className="vs-card o3-verify" aria-labelledby="au-verify">
        <div className="o3-doc-head">
          <h2 id="au-verify" className="o3-h2">
            {t("au.verify.title")}
            <HelpTip term={t("au.verify.term")}>{t("tip.chain")}</HelpTip>
          </h2>
          <button type="button" className="vs-btn vs-btn-primary" disabled={verify.pending} onClick={() => void verify.run()}>
            <VsIcon name="shield" /> {verify.pending ? t("au.verify.running") : t("au.verify.go")}
          </button>
        </div>
        <p>{t("au.verify.text")}</p>
        {verifyError != null && <Notice tone="red" title={t("o.failed")}>{errorText(verifyError, i18n)}</Notice>}
        {report &&
          (report.ok ? (
            <div className="o3-verdict is-pass" role="status">
              <VsIcon name="check" size={32} />
              <div>
                <p className="o3-verdict-title">{t("au.verify.pass")}</p>
                <p>{t("au.verify.passText", { n: formatNumber(report.chain.rows + report.denials.chain.rows), at: formatDate(report.checked_at, true) })}</p>
              </div>
            </div>
          ) : (
            <div className="o3-verdict is-fail" role="alert">
              <VsIcon name="alert" size={32} />
              <div>
                <p className="o3-verdict-title">{t("au.verify.fail")}</p>
                <p>{t("au.verify.failText", { at: report.first_break?.seq ?? report.denials.first_break?.seq ?? "–", kind: tk(`breakKind.${report.first_break?.kind ?? report.denials.first_break?.kind ?? ""}`, report.first_break?.kind ?? report.denials.first_break?.kind ?? "–") })}</p>
                <WhyLine tone="red">{t("au.verify.failWhy")}</WhyLine>
              </div>
            </div>
          ))}
      </section>

      <section className="vs-card" aria-labelledby="au-list">
        <h2 id="au-list" className="o3-h2">
          {t("au.list.title")}
        </h2>
        <div className="o3-filters">
          <label className="vs-field">
            <span className="vs-label">{t("au.f.from")}</span>
            <input className="vs-input" type="date" value={params.get("from") ?? ""} onChange={(e) => set({ from: e.target.value || null })} />
          </label>
          <label className="vs-field">
            <span className="vs-label">{t("au.f.to")}</span>
            <input className="vs-input" type="date" value={params.get("to") ?? ""} onChange={(e) => set({ to: e.target.value || null })} />
          </label>
          <label className="vs-field">
            <span className="vs-label">{t("au.f.area")}</span>
            <select className="vs-select" value={params.get("area") ?? ""} onChange={(e) => set({ area: e.target.value || null })}>
              <option value="">{t("au.f.any")}</option>
              {(data?.areas ?? []).map((a) => (
                <option key={a} value={a}>
                  {tk(`au.area.${a}`, a.replace(/_/g, " "))}
                </option>
              ))}
            </select>
          </label>
          <label className="vs-field">
            <span className="vs-label">{t("au.f.action")}</span>
            <select className="vs-select" value={params.get("action") ?? ""} onChange={(e) => set({ action: e.target.value || null })}>
              <option value="">{t("au.f.any")}</option>
              {["INSERT", "UPDATE", "DELETE"].map((a) => (
                <option key={a} value={a}>
                  {tk(`au.verb.${a}`, a)}
                </option>
              ))}
            </select>
          </label>
          <label className="vs-field">
            <span className="vs-label">{t("au.f.role")}</span>
            <select className="vs-select" value={params.get("actor_role") ?? ""} onChange={(e) => set({ actor_role: e.target.value || null })}>
              <option value="">{t("au.f.any")}</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {tk(`role.${r}`, r)}
                </option>
              ))}
            </select>
          </label>
          <form className="vs-field o3-search" role="search" onSubmit={onSearch}>
            <label className="vs-label" htmlFor="au-q">
              {t("au.f.number")}
            </label>
            <div className="o3-search-row">
              <input id="au-q" name="application_no" className="vs-input" defaultValue={params.get("application_no") ?? ""} key={params.get("application_no") ?? ""} maxLength={40} pattern="[A-Za-z0-9\-]*" />
              <button type="submit" className="vs-btn vs-btn-secondary">
                {t("au.searchGo")}
              </button>
            </div>
          </form>
        </div>
        {error ? (
          <ErrorState reference={errorRequestId(error)} onRetry={() => setTick((n) => n + 1)} />
        ) : !data ? (
          <LoadingState />
        ) : data.items.length === 0 ? (
          <EmptyState icon="search" title={t("au.empty")} text={t("au.emptyText")} />
        ) : (
          <>
            <div className="o3-toolbar">
              <p>
                {t("au.count", { n: formatNumber(data.total) })}
                <HelpTip term={t("au.countTerm")}>{t("au.countNote")}</HelpTip>
              </p>
              <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" onClick={exportCsv}>
                {t("o.export")}
              </button>
            </div>
            <div className="o3-table-wrap">
              <table className="vs-table o3-table">
                <caption className="vs-sr-only">{t("au.list.title")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("au.col.when")}</th>
                    <th scope="col">{t("au.col.what")}</th>
                    <th scope="col">{t("au.col.who")}</th>
                    <th scope="col">{t("o.col.number")}</th>
                    <th scope="col">
                      {t("au.col.seq")}
                      <HelpTip term={t("au.col.seq")}>{t("tip.seq")}</HelpTip>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((e, i) => (
                    <tr key={`${e.seq ?? "l"}-${i}`}>
                      <td data-label={t("au.col.when")}>{formatDate(e.created_at, true)}</td>
                      <td data-label={t("au.col.what")}>
                        <div>
                          {describe(e, i18n)}
                          <span className="o3-sub">
                            <StatusBadge tone={e.action === "DELETE" ? "red" : e.action === "INSERT" ? "green" : "blue"} label={tk(`au.verb.${e.action}`, e.action)} />
                          </span>
                        </div>
                      </td>
                      <td data-label={t("au.col.who")}>{e.actor_role ? tk(`role.${e.actor_role}`, e.actor_role) : tk(`au.actor.${e.actor_type ?? "SYSTEM"}`, t("au.actor.SYSTEM"))}</td>
                      <td data-label={t("o.col.number")}>
                        {e.application_id && e.application_no ? (
                          <Link to={`/applications/${encodeURIComponent(e.application_id)}`} className="o3-app-link">
                            {e.application_no}
                          </Link>
                        ) : (
                          t("o.none")
                        )}
                      </td>
                      <td data-label={t("au.col.seq")}>
                        <div>
                          {e.seq ? `#${e.seq}` : t("au.legacy")}
                          <span className="o3-sub o3-mono" title={e.record_hash}>
                            {e.record_hash.slice(0, 10)}…
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="o3-pager" aria-label={t("o.apps.pages")}>
              <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}>
                {t("common.previous")}
              </button>
              <span>{t("o.apps.pageOf", { page, pages })}</span>
              <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" disabled={page >= pages} onClick={() => set({ page: String(page + 1) })}>
                {t("common.next")}
              </button>
            </nav>
          </>
        )}
        <WhyLine>{t("au.privacy")}</WhyLine>
      </section>
    </div>
  );
}
