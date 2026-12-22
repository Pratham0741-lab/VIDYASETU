import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { BulkResult, WorklistItem, WorklistPage } from "../../api/responses";
import type { WorklistQuery } from "../../api/types";
import { useAuth } from "../../auth/AuthProvider";
import { can } from "../../auth/permissions";
import { useI18n } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import { ConfirmDialog, EmptyState, ErrorState, HelpTip, LoadingState, Notice, PageHeading, StatusBadge, useSubmitOnce, useToast, VsIcon, PageGuide } from "../../shared";
import { daysUntil, downloadCsv, STAGE_CARD, STAGES, stageTone, useFilterOptions, useSummary } from "./common";

const PAGE_SIZE = 25;
/** The backend's bulk limit (BULK_MAX_ITEMS). */
const BULK_MAX = 25;
const FILTER_KEYS = ["scheme", "district", "institution", "stage", "flagged", "held", "q"] as const;

/**
 * Applications in the officer's jurisdiction: filters (kept in the address so
 * a dashboard card opens the list already filtered), search by application
 * number, pages from the server, CSV export of every matching row, and bulk
 * verify for the officer's own stage.
 */
export default function ApplicationsScreen() {
  const i18n = useI18n();
  const { t, formatDate, formatNumber } = i18n;
  const toast = useToast();
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const { schemes, institutions } = useFilterOptions();
  const { summary } = useSummary();
  const [data, setData] = useState<WorklistPage | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [checked, setChecked] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [bulk, setBulk] = useState<BulkResult | null>(null);

  const page = Math.max(1, Number(params.get("page")) || 1);
  const query: WorklistQuery = useMemo(() => {
    const q: WorklistQuery = { page, page_size: PAGE_SIZE };
    for (const k of FILTER_KEYS) {
      const v = params.get(k);
      if (v) (q as Record<string, string>)[k] = v;
    }
    return q;
  }, [params, page]);

  useEffect(() => {
    let live = true;
    setError(null);
    setData(null);
    ep.listWorklist(query).then(
      (d) => live && setData(d),
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [query, tick]);

  const setParam = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!("page" in changes)) next.delete("page");
    setParams(next);
    setChecked([]);
  };

  const district = params.get("district") ?? "";
  const districts = useMemo(() => [...new Set(institutions.map((i) => i.district))].sort(), [institutions]);
  const instOptions = useMemo(() => institutions.filter((i) => !district || i.district.toLowerCase() === district.toLowerCase()), [institutions, district]);

  // Bulk verify only in the stages this officer acts in (Ministry approval has no verify).
  const actStages = (summary?.actionable_stages ?? []).filter((s) => s !== "MINISTRY_APPROVED");
  const canBulk = can(me?.role, "scrutiny.act") && actStages.length > 0;
  const selectable = (r: WorklistItem) => canBulk && actStages.includes(r.current_stage);
  const toggle = (id: string, on: boolean) => setChecked((c) => (on ? [...c, id].slice(0, BULK_MAX) : c.filter((x) => x !== id)));

  const exporter = useSubmitOnce(async () => {
    try {
      const all: WorklistItem[] = [];
      for (let p = 1; p <= 50; p++) {
        const r = await ep.listWorklist({ ...query, page: p, page_size: 100 });
        all.push(...r.items);
        if (all.length >= r.total || r.items.length === 0) break;
      }
      downloadCsv(
        "applications",
        [t("o.col.number"), t("o.col.scheme"), t("o.col.year"), t("o.col.district"), t("o.col.institution"), t("o.col.stage"), t("o.col.submitted"), t("o.col.due"), t("o.col.flags")],
        all.map((r) => [
          r.application_no,
          r.scheme_name,
          r.academic_year,
          r.jurisdiction_district ?? "",
          r.institution_name ?? r.institution_code ?? "",
          t(STAGE_CARD[r.current_stage as keyof typeof STAGE_CARD] ?? "o.stage.unknown"),
          formatDate(r.submitted_at),
          formatDate(r.stage_due_at),
          r.held ? t("o.flags.held") : r.open_flags ? t("o.flags.n", { n: r.open_flags }) : "",
        ]),
      );
    } catch (e) {
      toast.show(errorText(e, i18n), "red");
    }
  });

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    setParam({ q: search.trim() || null });
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const active = FILTER_KEYS.some((k) => params.get(k));
  const noOf = (id: string) => data?.items.find((r) => r.id === id)?.application_no ?? id.slice(0, 8);

  return (
    <div className="screen-o3">
      <PageHeading
        title={t("o.apps.title")}
        lead={t("o.apps.lead")}
        actions={
          <button type="button" className="vs-btn vs-btn-secondary" onClick={() => void exporter.run()} disabled={exporter.pending || !data?.total} aria-busy={exporter.pending}>
            <VsIcon name="download" size={18} />
            {t("o.apps.export")}
          </button>
        }
      />
      <PageGuide purpose={t("g.apps.purpose")} canDo={[t("g.apps.do1"), t("g.apps.do2"), t("g.apps.do3")]} next={t("g.apps.next")} />

      <form className="vs-card o3-filters" onSubmit={onSearch} aria-label={t("o.apps.filters")}>
        <div className="vs-field">
          <label htmlFor="f-scheme">{t("o.col.scheme")}</label>
          <select id="f-scheme" value={params.get("scheme") ?? ""} onChange={(e) => setParam({ scheme: e.target.value || null })}>
            <option value="">{t("o.filter.all")}</option>
            {schemes.map((s) => (
              <option key={s.scheme_code} value={s.scheme_code}>
                {s.scheme_name}
              </option>
            ))}
          </select>
        </div>
        <div className="vs-field">
          <label htmlFor="f-district">{t("o.col.district")}</label>
          <select id="f-district" value={district} onChange={(e) => setParam({ district: e.target.value || null, institution: null })}>
            <option value="">{t("o.filter.all")}</option>
            {districts.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
        <div className="vs-field">
          <label htmlFor="f-inst">{t("o.col.institution")}</label>
          <select id="f-inst" value={params.get("institution") ?? ""} onChange={(e) => setParam({ institution: e.target.value || null })}>
            <option value="">{t("o.filter.all")}</option>
            {instOptions.map((i) => (
              <option key={i.code} value={i.code}>
                {i.name}
              </option>
            ))}
          </select>
        </div>
        <div className="vs-field">
          <label htmlFor="f-stage">{t("o.col.stage")}</label>
          <select id="f-stage" value={params.get("stage") ?? ""} onChange={(e) => setParam({ stage: e.target.value || null })}>
            <option value="">{t("o.filter.all")}</option>
            {params.get("stage")?.includes(",") && <option value={params.get("stage") ?? ""}>{t("o.filter.several")}</option>}
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {t(STAGE_CARD[s])}
              </option>
            ))}
          </select>
        </div>
        <div className="vs-field">
          <label htmlFor="f-flags">{t("o.col.flags")}</label>
          <select
            id="f-flags"
            value={params.get("held") ? "held" : params.get("flagged") ? "flagged" : ""}
            onChange={(e) => setParam({ flagged: e.target.value === "flagged" ? "true" : null, held: e.target.value === "held" ? "true" : null })}
          >
            <option value="">{t("o.filter.all")}</option>
            <option value="flagged">{t("o.filter.flagged")}</option>
            <option value="held">{t("o.filter.held")}</option>
          </select>
        </div>
        <div className="vs-field o3-search">
          <label htmlFor="f-q">{t("o.apps.search")}</label>
          <span className="o3-search-row">
            <input id="f-q" type="search" value={search} maxLength={40} placeholder="VS-2025-26-…" onChange={(e) => setSearch(e.target.value.replace(/[^A-Za-z0-9-]/g, ""))} />
            <button type="submit" className="vs-btn vs-btn-primary">
              <VsIcon name="search" size={18} />
              <span className="vs-sr-only">{t("o.apps.search")}</span>
            </button>
          </span>
        </div>
        {active && (
          <button type="button" className="vs-btn vs-btn-ghost vs-btn-sm o3-clear" onClick={() => (setSearch(""), setParams(new URLSearchParams()))}>
            {t("o.filter.clear")}
          </button>
        )}
      </form>

      {canBulk && (
        <div className="o3-bulkbar" role="region" aria-label={t("o.bulk.region")}>
          <p>{checked.length ? t("o.bulk.selected", { n: checked.length, max: BULK_MAX }) : t("o.bulk.hint")}</p>
          <button type="button" className="vs-btn vs-btn-primary" disabled={checked.length === 0} onClick={() => (setBulk(null), setConfirming(true))}>
            <VsIcon name="check" size={18} />
            {t("o.bulk.verify", { n: checked.length })}
          </button>
        </div>
      )}

      {bulk && <BulkSummary result={bulk} />}

      {error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={() => setTick((n) => n + 1)} />
      ) : !data ? (
        <LoadingState />
      ) : data.items.length === 0 ? (
        <EmptyState icon="search" title={active ? t("o.apps.emptyFiltered") : t("o.apps.empty")} />
      ) : (
        <>
          <div className="o3-table-wrap">
            <table className="vs-table o3-table">
              <caption className="vs-sr-only">{t("o.apps.caption", { n: data.total })}</caption>
              <thead>
                <tr>
                  {canBulk && (
                    <th scope="col">
                      <span className="vs-sr-only">{t("o.bulk.select")}</span>
                    </th>
                  )}
                  <th scope="col">{t("o.col.number")}</th>
                  <th scope="col">{t("o.col.scheme")}</th>
                  <th scope="col">{t("o.col.place")}</th>
                  <th scope="col">{t("o.col.stage")}</th>
                  <th scope="col">
                    {t("o.col.due")}
                    <HelpTip term={t("o.term.due")}>{t("tip.due")}</HelpTip>
                  </th>
                  <th scope="col">
                    {t("o.col.flags")}
                    <HelpTip term={t("o.term.held")}>{t("tip.held")}</HelpTip>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => {
                  const d = daysUntil(r.stage_due_at);
                  return (
                    <tr key={r.id}>
                      {canBulk && (
                        <td data-label={t("o.bulk.select")}>
                          {selectable(r) ? (
                            <input
                              type="checkbox"
                              className="o3-check"
                              checked={checked.includes(r.id)}
                              disabled={!checked.includes(r.id) && checked.length >= BULK_MAX}
                              onChange={(e) => toggle(r.id, e.target.checked)}
                              aria-label={t("o.bulk.selectOne", { number: r.application_no })}
                            />
                          ) : (
                            <span className="muted" aria-hidden="true">
                              –
                            </span>
                          )}
                        </td>
                      )}
                      <td data-label={t("o.col.number")}><div>
                        <Link to={`/applications/${encodeURIComponent(r.id)}`} className="o3-app-link">
                          {r.application_no}
                        </Link>
                        <span className="o3-sub">{t("o.col.submittedOn", { date: formatDate(r.submitted_at) })}</span>
                      </div></td>
                      <td data-label={t("o.col.scheme")}><div>
                        {r.scheme_name}
                        <span className="o3-sub">{r.academic_year}</span>
                      </div></td>
                      <td data-label={t("o.col.place")}><div>
                        {r.institution_name ?? r.institution_code ?? t("o.none")}
                        <span className="o3-sub">{r.jurisdiction_district ?? t("o.none")}</span>
                      </div></td>
                      <td data-label={t("o.col.stage")}><div>
                        <StatusBadge tone={stageTone(r.current_stage)} label={t(STAGE_CARD[r.current_stage as keyof typeof STAGE_CARD] ?? "o.stage.unknown")} />
                        {r.needs_eligibility_review && <span className="o3-sub">{t("o.eligReview")}</span>}
                      </div></td>
                      <td data-label={t("o.col.due")}><div>
                        {r.stage_due_at ? formatDate(r.stage_due_at) : t("o.none")}
                        {d !== null && d < 0 && <span className="o3-sub o3-overdue">{t("dash.overdue", { n: -d })}</span>}
                      </div></td>
                      <td data-label={t("o.col.flags")}>
                        {r.held ? (
                          <StatusBadge tone="red" label={t("o.flags.held")} />
                        ) : r.open_flags ? (
                          <StatusBadge tone="amber" label={t("o.flags.n", { n: r.open_flags })} />
                        ) : (
                          <StatusBadge tone="grey" label={t("o.flags.none")} />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <nav className="vs-table-footer" aria-label={t("o.apps.pages")}>
            <p aria-live="polite">
              {t("o.apps.showing", {
                from: formatNumber((data.page - 1) * data.page_size + 1),
                to: formatNumber((data.page - 1) * data.page_size + data.items.length),
                total: formatNumber(data.total),
              })}
            </p>
            <div className="o3-pager">
              <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" disabled={page <= 1} onClick={() => setParam({ page: String(page - 1) })}>
                {t("o.apps.prev")}
              </button>
              <span>{t("o.apps.pageOf", { page, pages })}</span>
              <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" disabled={page >= pages} onClick={() => setParam({ page: String(page + 1) })}>
                {t("o.apps.next")}
              </button>
            </div>
          </nav>
        </>
      )}

      <ConfirmDialog
        open={confirming}
        title={t("o.bulk.confirmTitle", { n: checked.length })}
        confirmLabel={t("o.bulk.verify", { n: checked.length })}
        errorText={(e) => errorText(e, i18n)}
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          const r = await ep.bulkAction({ action: "VERIFY", application_ids: checked, dry_run: false });
          setConfirming(false);
          setBulk(r);
          setChecked([]);
          setTick((n) => n + 1);
        }}
      >
        <p>{t("o.bulk.confirmText")}</p>
        <p className="o3-sub">{checked.map(noOf).join(", ")}</p>
      </ConfirmDialog>
    </div>
  );
}

/** "6 verified, 2 skipped: needs review", with a link to each skipped application. */
function BulkSummary({ result }: { result: BulkResult }) {
  const i18n = useI18n();
  const { t, tk } = i18n;
  const skipped = result.items.filter((i) => i.outcome === "SKIPPED");
  const reasons = [...new Set(skipped.map((s) => tk(`skip.${s.skip_reason}`, s.skip_reason ?? "")))].join("; ");
  const title = skipped.length
    ? t("o.bulk.resultSkipped", { done: result.changed, skipped: skipped.length, reasons })
    : t("o.bulk.result", { done: result.changed });
  return (
    <div role="status">
      <Notice tone={skipped.length ? "amber" : "green"} title={title}>
        {skipped.length > 0 && (
          <ul className="o3-skips">
            {skipped.map((s) => (
              <li key={s.application_id}>
                <Link to={`/applications/${encodeURIComponent(s.application_id)}`}>{s.application_no ?? s.application_id.slice(0, 8)}</Link>
                {": "}
                {tk(`skip.${s.skip_reason}`, s.skip_reason ?? "")}
              </li>
            ))}
          </ul>
        )}
      </Notice>
    </div>
  );
}

