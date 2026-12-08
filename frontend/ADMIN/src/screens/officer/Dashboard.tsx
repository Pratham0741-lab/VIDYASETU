import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { WorklistItem, WorklistSummary } from "../../api/responses";
import { useAuth } from "../../auth/AuthProvider";
import { useI18n, type MessageKey } from "../../i18n";
import { errorRequestId } from "../../i18n/errors";
import { EmptyState, ErrorState, LoadingState, PageHeading, StatusBadge, VsIcon, type StatusTone, type VsIconName, PageGuide } from "../../shared";
import { useJurisdiction } from "../../layout";
import { AFTER_INSTITUTE, daysUntil, STAGE_CARD, STAGES, useSummary } from "./common";

interface Card {
  key: string;
  label: MessageKey;
  count: number;
  /** query string for the Applications list */
  to: string;
  icon: VsIconName;
  tone: StatusTone;
}

const sum = (s: WorklistSummary, stages: readonly string[]) => stages.reduce((n, k) => n + (s.by_stage[k] ?? 0), 0);

/** The count cards for a role: what this officer works on, each opening the filtered list. */
function cardsFor(s: WorklistSummary): Card[] {
  const list = (q: string) => `/applications?${q}`;
  if (s.role === "INSTITUTE_NODAL_OFFICER")
    return [
      { key: "pending", label: "dash.ino.pending", count: s.by_stage.INO_VERIFIED ?? 0, to: list("stage=INO_VERIFIED"), icon: "clock", tone: "amber" },
      { key: "returned", label: "dash.returned", count: s.by_stage.DEFECTIVE ?? 0, to: list("stage=DEFECTIVE"), icon: "undo", tone: "red" },
      { key: "verified", label: "dash.ino.verified", count: sum(s, AFTER_INSTITUTE), to: list(`stage=${AFTER_INSTITUTE.join(",")}`), icon: "check", tone: "green" },
    ];
  if (s.role === "DISTRICT_NODAL_OFFICER")
    return [
      { key: "pending", label: "dash.dno.pending", count: s.by_stage.DNO_VERIFIED ?? 0, to: list("stage=DNO_VERIFIED"), icon: "clock", tone: "amber" },
      { key: "flagged", label: "dash.flagged", count: s.flagged, to: list("flagged=true"), icon: "alert", tone: "red" },
      { key: "held", label: "dash.held", count: s.held, to: list("held=true"), icon: "pause", tone: "grey" },
    ];
  // State officer and Ministry: the whole pipeline, then flags and unassigned work.
  return [
    ...STAGES.map((st) => ({
      key: st,
      label: STAGE_CARD[st],
      count: s.by_stage[st] ?? 0,
      to: list(`stage=${st}`),
      icon: (st === "DEFECTIVE" ? "undo" : st === "REJECTED" ? "x" : st === "WITHDRAWN" ? "minus" : st === "DISBURSED" ? "rupee" : st === "MINISTRY_APPROVED" ? "check" : "clock") as VsIconName,
      tone: (s.actionable_stages.includes(st) ? "amber" : "blue") as StatusTone,
    })),
    { key: "flagged", label: "dash.flagged", count: s.flagged, to: list("flagged=true"), icon: "alert", tone: "red" },
    { key: "held", label: "dash.held", count: s.held, to: list("held=true"), icon: "pause", tone: "grey" },
    { key: "ud", label: "dash.unassignedDistrict", count: s.unassigned_district ?? 0, to: "/unassigned/district", icon: "info", tone: "grey" },
    { key: "ui", label: "dash.unassignedInstitution", count: s.unassigned_institution ?? 0, to: "/unassigned/institution", icon: "info", tone: "grey" },
  ];
}

/** Officer dashboard: role-adaptive count cards and the nearest deadlines in the officer's queue. */
export default function OfficerDashboard() {
  const i18n = useI18n();
  const { t, formatNumber } = i18n;
  const { me } = useAuth();
  const jurisdiction = useJurisdiction();
  const { summary, error, reload } = useSummary();

  return (
    <div className="screen-o3">
      <PageHeading
        eyebrow={me ? t(`role.${me.role}` as MessageKey) : undefined}
        title={t("dash.title")}
        lead={t("dash.lead", { place: jurisdiction })}
      />
      <PageGuide purpose={t("g.dash.purpose")} canDo={[t("g.dash.do1"), t("g.dash.do2"), t("g.dash.do3")]} next={t("g.dash.next")} />
      {error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={reload} />
      ) : !summary ? (
        <LoadingState />
      ) : (
        <>
          <section aria-labelledby="dash-counts">
            <h2 id="dash-counts" className="vs-section-title">
              {t("dash.counts")}
            </h2>
            <ul className="o3-cards">
              {cardsFor(summary).map((c) => (
                <li key={c.key}>
                  <Link to={c.to} className={`o3-card is-${c.tone}`}>
                    <span className="o3-card-icon" aria-hidden="true">
                      <VsIcon name={c.icon} size={20} />
                    </span>
                    <span className="o3-card-count">{formatNumber(c.count)}</span>
                    <span className="o3-card-label">{t(c.label)}</span>
                    <span className="o3-card-go">
                      {t("dash.open")}
                      <VsIcon name="arrowRight" size={16} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="vs-field-hint">{t("dash.countsNote")}</p>
            <TermList keys={cardsFor(summary).map((c) => c.key)} />
          </section>
          <Deadlines summary={summary} />
        </>
      )}
    </div>
  );
}

/** The five nearest due dates among applications waiting for this officer. */
function Deadlines({ summary }: { summary: WorklistSummary }) {
  const i18n = useI18n();
  const { t, formatDate } = i18n;
  const [rows, setRows] = useState<WorklistItem[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setError(null);
    ep.listWorklist({ actionable: "true", page_size: 100 }).then(
      (p) =>
        setRows(
          p.items
            .filter((r) => r.stage_due_at)
            .sort((a, b) => (a.stage_due_at ?? "").localeCompare(b.stage_due_at ?? ""))
            .slice(0, 5),
        ),
      setError,
    );
  }, [tick]);

  return (
    <section className="vs-card vs-card-white o3-deadlines" aria-labelledby="dash-deadlines">
      <h2 id="dash-deadlines" className="vs-card-title">
        {t("dash.deadlines")}
      </h2>
      {summary.actionable_stages.length === 0 || summary.role === "MINISTRY_OFFICER" ? (
        <p className="muted">{t("dash.deadlinesNone")}</p>
      ) : error ? (
        <ErrorState reference={errorRequestId(error)} onRetry={() => setTick((n) => n + 1)} />
      ) : !rows ? (
        <LoadingState />
      ) : rows.length === 0 ? (
        <EmptyState icon="calendar" title={t("dash.deadlinesEmpty")} />
      ) : (
        <ul className="o3-deadline-list">
          {rows.map((r) => {
            const d = daysUntil(r.stage_due_at);
            const tone: StatusTone = d === null ? "grey" : d < 0 ? "red" : d <= 2 ? "amber" : "green";
            const label = d === null ? "" : d < 0 ? t("dash.overdue", { n: -d }) : d === 0 ? t("dash.dueToday") : t("dash.dueIn", { n: d });
            return (
              <li key={r.id}>
                <Link to={`/applications/${encodeURIComponent(r.id)}`} className="o3-deadline">
                  <span className="o3-deadline-no">{r.application_no}</span>
                  <span className="o3-deadline-meta">
                    {r.scheme_name} · {formatDate(r.stage_due_at)}
                  </span>
                  <StatusBadge tone={tone} label={label} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <p className="vs-field-hint">{t("dash.announcementsNone")}</p>
    </section>
  );
}

/** Plain meanings of the words on the count cards (cards are links, so no (i) buttons inside them). */
function TermList({ keys }: { keys: string[] }) {
  const { t } = useI18n();
  const terms: Array<[string, MessageKey, MessageKey]> = [
    ["returned", "o.term.returned", "tip.returned"],
    ["flagged", "o.term.flagged", "tip.flagged"],
    ["held", "o.term.held", "tip.held"],
    ["ud", "o.term.unassigned", "tip.unassigned"],
  ];
  const shown = terms.filter(([k]) => keys.includes(k));
  if (shown.length === 0) return null;
  return (
    <details className="o3-terms">
      <summary>{t("o.termsTitle")}</summary>
      <dl>
        {shown.map(([k, term, tip]) => (
          <div key={k}>
            <dt>{t(term)}</dt>
            <dd>{t(tip)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
