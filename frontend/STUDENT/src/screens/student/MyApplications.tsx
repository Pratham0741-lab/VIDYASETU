import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { Application, DeficiencyList, Draft, Notification, Stage } from "../../api/responses";
import { useI18n } from "../../i18n";
import { errorRequestId } from "../../i18n/errors";
import { NOTIFICATIONS_CHANGED } from "../../layout";
import { useSchemeCatalogue } from "../../schemes";
import { EmptyState, ErrorState, LoadingState, Notice, PageHeading, plainDates, StatusBadge, useSubmitOnce, VsIcon, PageGuide } from "../../shared";
import { GateReasonList, stillRefused } from "./gateReasons";
import { STAGE_SENTENCE, stageBadge } from "./status";

/** The officer's reasons for returning an application, in plain words (never raw codes or objects). */
export function useReturnedReasons() {
  const { t, tk } = useI18n();
  return (list: DeficiencyList | null): string[] => {
    if (!list) return [];
    const open = list.deficiencies.filter((d) => d.status === "OPEN");
    const reasons = open.flatMap((d) => {
      if (d.itemised) {
        return d.items
          .filter((i) => i.status !== "RESOLVED")
          .map((i) => {
            const what = i.document_slot ? tk(`slot.${i.document_slot}`, i.document_slot.replace(/_/g, " ")) : t("def.allDocuments");
            const problem = i.problem_code ? tk(i.problem_code, t("def.problemUnknown")) : t("def.problemUnknown");
            return `${what}: ${problem}`;
          });
      }
      return [typeof d.title === "string" && d.title.trim() ? d.title.trim() : tk(`deficiency.${d.code}`, t("returned.generic"))];
    });
    return [...new Set(reasons)];
  };
}

/** Banner for an application returned for correction: the reason and the way to fix it. */
export function ReturnedBanner({ app, list }: { app: Pick<Application, "id" | "application_no">; list: DeficiencyList | null }) {
  const { t } = useI18n();
  const reasonsOf = useReturnedReasons();
  const reasons = reasonsOf(list);
  const refusal = reasons.length === 0 ? list?.gate_refusal : null;
  if (refusal) {
    const again = stillRefused(refusal);
    return (
      <div className="s2-returned">
        <Notice tone="red" title={t("gate.title", { number: app.application_no })}>
          <p>{t("gate.text")}</p>
          <GateReasonList refusal={refusal} />
          <p className="s2-actions">
            <Link className="vs-btn vs-btn-primary vs-btn-sm" to={`/deficiencies?app=${encodeURIComponent(app.id)}`}>
              {t(again ? "gate.open" : "returned.fix")}
            </Link>
            {again && (
              <Link className="vs-btn vs-btn-secondary vs-btn-sm" to="/apply?new=1">
                {t("gate.otherSchemes")}
              </Link>
            )}
          </p>
        </Notice>
      </div>
    );
  }
  return (
    <div className="s2-returned">
      <Notice tone="red" title={t("returned.title", { number: app.application_no })}>
        {reasons.length > 0 ? (
          <>
            <p>{t("returned.text")}</p>
            <ul className="s2-reasons">
              {reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </>
        ) : (
          <p>{t("returned.generic")}</p>
        )}
        <p className="s2-actions">
          <Link className="vs-btn vs-btn-primary vs-btn-sm" to={`/deficiencies?app=${encodeURIComponent(app.id)}`}>
            {t("returned.fix")}
          </Link>
        </p>
      </Notice>
    </div>
  );
}

/** My Applications: the landing tab after signing in. */
export default function MyApplicationsScreen() {
  const { t, formatDate } = useI18n();
  const { schemes } = useSchemeCatalogue();
  const [apps, setApps] = useState<Application[] | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [returned, setReturned] = useState<Record<string, DeficiencyList | null>>({});
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const list = await ep.listApplications();
      setApps(list);
      ep.listDrafts().then((d) => setDrafts(d.filter((x) => x.status === "DRAFT")), () => setDrafts([]));
      const defective = list.filter((a) => a.current_stage === "DEFECTIVE");
      const entries = await Promise.all(defective.map(async (a) => [a.id, await ep.listDeficiencies(a.id).catch(() => null)] as const));
      setReturned(Object.fromEntries(entries));
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const schemeName = useMemo(() => {
    const map = new Map((schemes ?? []).map((s) => [s.versionId, s.name]));
    return (id: string) => map.get(id) ?? null;
  }, [schemes]);

  const draft = drafts.sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];

  return (
    <div className="screen-s2">
      <PageHeading
        title={t("nav.myApplications")}
        lead={t("apps.lead")}
        actions={
          <Link to="/apply?new=1" className="vs-btn vs-btn-primary">
            <VsIcon name="edit" size={18} />
            {t("apps.applyNew")}
          </Link>
        }
      />
      <PageGuide purpose={t("g.myapps.purpose")} canDo={[t("g.myapps.do1"), t("g.myapps.do2"), t("g.myapps.do3")]} next={t("g.myapps.next")} />

      {error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={() => void load()} />
      ) : !apps ? (
        <LoadingState />
      ) : (
        <>
          {apps
            .filter((a) => a.current_stage === "DEFECTIVE")
            .map((a) => (
              <ReturnedBanner key={a.id} app={a} list={returned[a.id] ?? null} />
            ))}

          {draft && (
            <div className="s2-gap">
              <Notice tone="blue" title={t("apps.draftTitle")}>
                <p>{t("apps.draftText", { date: formatDate(draft.updated_at, true) })}</p>
                <p className="s2-actions">
                  <Link className="vs-btn vs-btn-secondary vs-btn-sm" to="/apply">
                    {t("apps.draftContinue")}
                  </Link>
                </p>
              </Notice>
            </div>
          )}

          {apps.length === 0 ? (
            <EmptyState
              title={t("apps.emptyTitle")}
              text={t("apps.emptyText")}
              action={
                <Link to="/apply?new=1" className="vs-btn vs-btn-primary">
                  {t("apps.applyNew")}
                </Link>
              }
            />
          ) : (
            <ul className="s2-app-list" aria-label={t("nav.myApplications")}>
              {apps.map((a) => {
                const badge = stageBadge(a.current_stage);
                const name = schemeName(a.scheme_version_id);
                return (
                  <li key={a.id} className="vs-card vs-card-white s2-app">
                    <div className="s2-app-head">
                      <div>
                        <p className="s2-app-no">{a.application_no}</p>
                        <h2 className="s2-app-title">{name ?? t("apps.schemeUnknown")}</h2>
                      </div>
                      <StatusBadge tone={badge.tone} label={t(badge.key)} />
                    </div>
                    <p>{t(STAGE_SENTENCE[a.current_stage as Stage] ?? "apps.badge.unknown")}</p>
                    <dl className="vs-kv s2-app-kv">
                      <dt>{t("track.year")}</dt>
                      <dd>{a.academic_year}</dd>
                      <dt>{t("apps.submittedOn")}</dt>
                      <dd>{a.submitted_at ? formatDate(a.submitted_at) : t("apps.notYet")}</dd>
                      {a.institution_name && (
                        <>
                          <dt>{t("apps.institution")}</dt>
                          <dd>{a.institution_name}</dd>
                        </>
                      )}
                    </dl>
                    <p className="s2-actions">
                      <Link className="vs-btn vs-btn-primary vs-btn-sm" to={`/applications/${encodeURIComponent(a.id)}`} aria-label={t("apps.viewStatusFor", { number: a.application_no })}>
                        {t("apps.viewStatus")}
                      </Link>
                      <Link className="vs-btn vs-btn-secondary vs-btn-sm" to={`/documents?app=${encodeURIComponent(a.id)}`} aria-label={t("apps.documentsFor", { number: a.application_no })}>
                        {t("nav.myDocuments")}
                      </Link>
                    </p>
                  </li>
                );
              })}
            </ul>
          )}

          <Notifications />
        </>
      )}
    </div>
  );
}

function Notifications() {
  const { t, formatDate } = useI18n();
  const [notes, setNotes] = useState<Notification[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    setError(null);
    ep.listNotifications().then((r) => setNotes(r.notifications), setError);
  }, []);
  useEffect(load, [load]);
  const { run, pending } = useSubmitOnce(async (id: string) => {
    try {
      await ep.markNotificationRead(id);
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
      setNotes((list) => list?.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n)) ?? null);
    } catch (e) {
      setError(e);
    }
  });
  const shown = (notes ?? []).slice(0, 10);
  return (
    <section className="vs-section" aria-labelledby="s2-notes">
      <h2 id="s2-notes" className="vs-section-title">
        {t("dash.notesTitle")}
      </h2>
      {error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={load} />
      ) : !notes ? (
        <LoadingState />
      ) : shown.length === 0 ? (
        <EmptyState icon="megaphone" title={t("dash.notesEmpty")} />
      ) : (
        <ul className="s2-notes">
          {shown.map((n) => (
            <li key={n.id} className={n.read_at ? "is-read" : "is-unread"}>
              <div>
                <p className="s2-note-date">{formatDate(n.created_at, true)}</p>
                <p className="s2-note-title">{n.subject ? plainDates(n.subject, (iso) => formatDate(iso)) : t("apps.noteUpdate")}</p>
                {n.body && <p className="s2-note-body">{plainDates(n.body, (iso) => formatDate(iso))}</p>}
                {n.template_key.startsWith("renewal.") && n.application_id && (
                  <Link to={`/renewal?app=${encodeURIComponent(n.application_id)}`}>{t("dash.openRenewal")}</Link>
                )}
              </div>
              {n.read_at ? (
                <StatusBadge tone="grey" label={t("dash.read")} />
              ) : (
                <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" disabled={pending} onClick={() => void run(n.id)}>
                  {t("dash.markRead")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
