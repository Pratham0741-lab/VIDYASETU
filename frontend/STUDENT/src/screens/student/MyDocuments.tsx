import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { DeficiencyList } from "../../api/responses";
import { useMyApplications } from "../../applications";
import { useI18n } from "../../i18n";
import { errorRequestId } from "../../i18n/errors";
import { EmptyState, ErrorState, LoadingState, Notice, PageHeading, StatusBadge, PageGuide } from "../../shared";
import { DocumentChecklist } from "./documents";
import { stageBadge } from "./status";

/**
 * My Documents: the documents of one application (chosen with ?app=, else the
 * newest), each with its badge and, where the application still takes
 * documents, an upload / re-upload button. While an application is returned
 * with itemised problems, only the named documents can be uploaded again.
 */
export default function MyDocumentsScreen() {
  const { t } = useI18n();
  const { apps, selected, select, error, reload } = useMyApplications();
  const [allowed, setAllowed] = useState<ReadonlySet<string> | null | undefined>(undefined);

  useEffect(() => {
    if (!selected) return;
    if (selected.current_stage !== "DEFECTIVE") {
      setAllowed(null);
      return;
    }
    setAllowed(undefined);
    ep.listDeficiencies(selected.id).then(
      (list: DeficiencyList) => {
        const items = list.deficiencies.filter((d) => d.status === "OPEN" && d.itemised).flatMap((d) => d.items.filter((i) => i.status !== "RESOLVED"));
        // An item about no particular document reopens every document.
        if (items.length === 0 || items.some((i) => i.document_slot === null)) setAllowed(null);
        else setAllowed(new Set(items.map((i) => i.document_slot as string)));
      },
      () => setAllowed(null),
    );
  }, [selected]);

  return (
    <div className="screen-s2">
      <PageHeading title={t("nav.myDocuments")} lead={t("docs.lead")} />
      <PageGuide purpose={t("g.docs.purpose")} canDo={[t("g.docs.do1"), t("g.docs.do2")]} next={t("g.docs.next")} />
      {error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={() => void reload()} />
      ) : !apps ? (
        <LoadingState />
      ) : !selected ? (
        <EmptyState
          title={t("docs.emptyTitle")}
          text={t("docs.emptyText")}
          action={
            <Link to="/apply?new=1" className="vs-btn vs-btn-primary">
              {t("apps.applyNew")}
            </Link>
          }
        />
      ) : (
        <>
          {apps.length > 1 && (
            <div className="vs-field s2-picker">
              <label htmlFor="doc-app">{t("apps.pick")}</label>
              <select id="doc-app" value={selected.id} onChange={(e) => select(e.target.value)}>
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.application_no} · {a.academic_year}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="s2-app-head s2-gap">
            <p className="s2-app-no">{selected.application_no}</p>
            <StatusBadge tone={stageBadge(selected.current_stage).tone} label={t(stageBadge(selected.current_stage).key)} />
          </div>
          {selected.current_stage === "DEFECTIVE" && allowed instanceof Set && (
            <div className="s2-gap">
              <Notice tone="amber" title={t("docs.onlyNamed")}>
                <Link to={`/deficiencies?app=${encodeURIComponent(selected.id)}`}>{t("returned.fix")}</Link>
              </Notice>
            </div>
          )}
          {allowed === undefined ? <LoadingState /> : <DocumentChecklist key={selected.id} applicationId={selected.id} allowedSlots={allowed} />}
        </>
      )}
    </div>
  );
}
