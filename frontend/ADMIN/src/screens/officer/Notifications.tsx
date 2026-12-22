import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { OfficerNotification } from "../../api/responses";
import { useI18n, type MessageKey } from "../../i18n";
import { errorRequestId } from "../../i18n/errors";
import { NOTIFICATIONS_CHANGED } from "../../layout";
import { EmptyState, ErrorState, LoadingState, Notice, PageGuide, PageHeading, StatusBadge, useSubmitOnce } from "../../shared";

const FILTERS = ["unread", "all"] as const;

/** The page where the officer acts on this message. */
function workFor(n: OfficerNotification): { to: string; label: MessageKey } | null {
  if (n.template_key.startsWith("officer.renewal_")) return { to: "/renewals", label: "nt.open.renewals" };
  if (n.template_key === "officer.grievance_raised") return { to: "/grievances", label: "nt.open.grievances" };
  if (n.template_key === "officer.selection_run_summary") return { to: "/selection", label: "nt.open.selection" };
  return n.application_id ? { to: `/applications/${encodeURIComponent(n.application_id)}`, label: "nt.open.application" } : null;
}

const APPLICATION_NO = /VS-\d{4}-\d{2}-[0-9A-F]+/;
/** Stored messages carry computer dates and codes; show dates the way the rest of the portal does. */
const plainBody = (body: string, date: (iso: string) => string) =>
  body
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, date)
    .replace(/ Reference: [0-9a-f-]{36}\./, "")
    .replace(/ \([A-Z]+(?:_[A-Z]+)*\)(?= for )/, "");

/**
 * The officer's own messages from the portal. Each says what happened, when,
 * and leads to the page where the work is done. "Still waiting for you" comes
 * from the live work list, because a message stays after the work is finished.
 */
export default function NotificationsScreen() {
  const { t, tk, formatDate, formatNumber } = useI18n();
  const [params, setParams] = useSearchParams();
  const filter = params.get("show") === "all" ? "all" : "unread";
  const [notes, setNotes] = useState<OfficerNotification[] | null>(null);
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<unknown>(null);
  const [cleared, setCleared] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    setError(null);
    setNotes(null);
    ep.listNotifications(filter === "unread").then((r) => live && setNotes(r.notifications), (e) => live && setError(e));
    return () => {
      live = false;
    };
  }, [filter, tick]);
  useEffect(() => {
    let live = true;
    // Without the work list the messages still make sense; only the "still waiting" badge is missing.
    ep.listWorklist({ actionable: "true", page_size: 100 }).then((p) => live && setWaiting(new Set(p.items.map((i) => i.id))), () => undefined);
    return () => {
      live = false;
    };
  }, []);

  const changed = () => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
  const markOne = useSubmitOnce(async (id: string) => {
    try {
      await ep.markNotificationRead(id);
      setNotes((list) => list?.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n)) ?? null);
      changed();
    } catch (e) {
      setError(e);
    }
  });
  // The api marks one message at a time and lists 50, so older unread ones come up in the next round.
  const markAll = useSubmitOnce(async () => {
    try {
      for (let round = 0; round < 20; round++) {
        const { notifications } = await ep.listNotifications(true);
        if (!notifications.length) break;
        for (let i = 0; i < notifications.length; i += 5) await Promise.all(notifications.slice(i, i + 5).map((n) => ep.markNotificationRead(n.id)));
      }
      setCleared(true);
      setTick((n) => n + 1);
    } catch (e) {
      setError(e);
    }
    changed();
  });
  const busy = markOne.pending || markAll.pending;

  return (
    <div className="screen-o3">
      <PageHeading title={t("nt.title")} lead={t("nt.lead")} />
      <PageGuide purpose={t("nt.guide.purpose")} canDo={[t("nt.guide.do1"), t("nt.guide.do2"), t("nt.guide.do3")]} next={t("nt.guide.next")} />
      <div className="o3-actions">
        <nav className="o3-segments" aria-label={t("nt.filter")}>
          {FILTERS.map((f) => (
            <button key={f} type="button" className={`vs-btn vs-btn-sm ${f === filter ? "vs-btn-primary" : "vs-btn-secondary"}`} aria-pressed={f === filter} onClick={() => setParams(f === "all" ? { show: "all" } : {}, { replace: true })}>
              {t(`nt.f.${f}`)}
            </button>
          ))}
        </nav>
        {notes?.some((n) => !n.read_at) && (
          <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" disabled={busy} onClick={() => void markAll.run()}>
            {t("nt.markAll")}
          </button>
        )}
      </div>
      {cleared && <Notice tone="green" title={t("nt.marked")} />}
      {error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={() => setTick((n) => n + 1)} />
      ) : !notes ? (
        <LoadingState />
      ) : notes.length === 0 ? (
        <EmptyState icon="check" title={t(filter === "all" ? "nt.emptyAll" : "nt.empty")} text={t(filter === "all" ? "nt.emptyAllText" : "nt.emptyText")} />
      ) : (
        <>
          <ul className="o3-flags">
            {notes.map((n) => {
              const work = workFor(n);
              const no = n.subject?.match(APPLICATION_NO)?.[0];
              const title = [tk(`nt.t.${n.template_key.replace("officer.", "")}`, n.subject ?? t("nt.other")), no].filter(Boolean).join(" · ");
              return (
                <li key={n.id} className={`o3-flag o3-note ${n.read_at ? "is-read" : "is-unread"}`}>
                  <div className="o3-doc-head">
                    <h2 className="o3-doc-title">{title}</h2>
                    <span className="o3-actions">
                      {n.application_id && work?.label === "nt.open.application" && waiting.has(n.application_id) && <StatusBadge tone="amber" label={t("nt.waiting")} />}
                      <StatusBadge tone={n.read_at ? "grey" : "blue"} label={t(n.read_at ? "nt.read" : "nt.new")} />
                    </span>
                  </div>
                  <p className="o3-sub">{formatDate(n.created_at, true)}</p>
                  <p className="o3-note-body" lang={n.locale}>
                    {plainBody(n.body, (iso) => formatDate(iso))}
                  </p>
                  <div className="o3-actions">
                    {work && (
                      <Link className="vs-btn vs-btn-primary vs-btn-sm" to={work.to} aria-label={`${t(work.label)}: ${title}`} onClick={() => !n.read_at && void markOne.run(n.id)}>
                        {t(work.label)}
                      </Link>
                    )}
                    {!n.read_at && (
                      <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" aria-label={t("nt.markReadFor", { title })} disabled={busy} onClick={() => void markOne.run(n.id)}>
                        {t("nt.markRead")}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {notes.length >= ep.NOTIFICATIONS_PAGE && <p className="vs-field-hint">{t("nt.limit", { n: formatNumber(ep.NOTIFICATIONS_PAGE) })}</p>}
        </>
      )}
    </div>
  );
}
