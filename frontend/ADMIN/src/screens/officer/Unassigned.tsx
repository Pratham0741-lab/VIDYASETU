import { useEffect, useState } from "react";
import { Link, NavLink, useParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { WorklistPage } from "../../api/responses";
import { useI18n } from "../../i18n";
import { errorRequestId } from "../../i18n/errors";
import { EmptyState, ErrorState, LoadingState, Notice, PageHeading, StatusBadge, PageGuide } from "../../shared";
import { STAGE_CARD, stageTone } from "./common";

type Kind = "district" | "institution";

/**
 * State officer and Ministry: applications nobody below can act on, because
 * the district has no institute and district officer, or the institution has
 * no institute officer. Each row says why and since when.
 */
export default function UnassignedScreen() {
  const { kind: raw } = useParams();
  const kind: Kind = raw === "institution" ? "institution" : "district";
  const i18n = useI18n();
  const { t, formatDate } = i18n;
  const [data, setData] = useState<WorklistPage | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    ep.listWorklist({ unassigned: kind, page_size: 100 }).then(
      (d) => live && setData(d),
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [kind, tick]);

  return (
    <div className="screen-o3">
      <PageHeading title={t("o.un.title")} lead={t("o.un.lead")} />
      <PageGuide purpose={t("g.unassigned.purpose")} canDo={[t("g.unassigned.do1"), t("g.unassigned.do2")]} next={t("g.unassigned.next")} />
      <nav className="o3-segments" aria-label={t("o.un.kinds")}>
        <NavLink to="/unassigned/district" className={({ isActive }) => `vs-btn vs-btn-sm ${isActive ? "vs-btn-primary" : "vs-btn-secondary"}`}>
          {t("dash.unassignedDistrict")}
        </NavLink>
        <NavLink to="/unassigned/institution" className={({ isActive }) => `vs-btn vs-btn-sm ${isActive ? "vs-btn-primary" : "vs-btn-secondary"}`}>
          {t("dash.unassignedInstitution")}
        </NavLink>
      </nav>
      <Notice tone="blue" title={kind === "district" ? t("o.un.districtWhy") : t("o.un.institutionWhy")}>
        {kind === "district" ? t("o.un.districtText") : t("o.un.institutionText")}
      </Notice>
      {error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={() => setTick((n) => n + 1)} />
      ) : !data ? (
        <LoadingState />
      ) : data.items.length === 0 ? (
        <EmptyState icon="check" title={t("o.un.empty")} text={t("o.un.emptyText")} />
      ) : (
        <div className="o3-table-wrap">
          <table className="vs-table o3-table">
            <caption className="vs-sr-only">{t("o.un.caption", { n: data.total })}</caption>
            <thead>
              <tr>
                <th scope="col">{t("o.col.number")}</th>
                <th scope="col">{t("o.col.place")}</th>
                <th scope="col">{t("o.col.stage")}</th>
                <th scope="col">{t("o.un.reason")}</th>
                <th scope="col">{t("o.un.since")}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id}>
                  <td data-label={t("o.col.number")}><div>
                    <Link to={`/applications/${encodeURIComponent(r.id)}`} className="o3-app-link">
                      {r.application_no}
                    </Link>
                    <span className="o3-sub">{r.scheme_name}</span>
                  </div></td>
                  <td data-label={t("o.col.place")}><div>
                    {r.institution_name ?? r.institution_code ?? t("o.none")}
                    <span className="o3-sub">{[r.jurisdiction_district, r.jurisdiction_state].filter(Boolean).join(", ")}</span>
                  </div></td>
                  <td data-label={t("o.col.stage")}>
                    <StatusBadge tone={stageTone(r.current_stage)} label={t(STAGE_CARD[r.current_stage as keyof typeof STAGE_CARD] ?? "o.stage.unknown")} />
                  </td>
                  <td data-label={t("o.un.reason")}>{kind === "district" ? t("o.un.reasonDistrict", { district: r.jurisdiction_district ?? t("o.none") }) : t("o.un.reasonInstitution", { institution: r.institution_code ?? t("o.none") })}</td>
                  <td data-label={t("o.un.since")}>{formatDate((kind === "district" ? r.unassigned_district_at : r.unassigned_institution_at) ?? r.submitted_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
