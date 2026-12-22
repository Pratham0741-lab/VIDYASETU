import { Link } from "react-router-dom";
import { useI18n } from "../../i18n";
import { errorRequestId } from "../../i18n/errors";
import { incomeLimit, useSchemeCatalogue } from "../../schemes";
import { EmptyState, ErrorState, LoadingState, PageHeading, StatusBadge, VsIcon, PageGuide } from "../../shared";

/** Public scheme list (UI redesign, Stage 1). */
export default function SchemeListScreen() {
  const { t, formatDate, formatAmount } = useI18n();
  const { schemes, error, retry } = useSchemeCatalogue();
  let body;
  if (error && !schemes) body = <ErrorState reference={errorRequestId(error)} onRetry={retry} />;
  else if (!schemes) body = <LoadingState />;
  else if (!schemes.length) body = <EmptyState title={t("plist.empty")} />;
  else
    body = (
      <div className="vs-grid">
        {[...schemes]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((s) => {
            const limit = incomeLimit(s.form);
            return (
              <article key={s.versionId} className="vs-scheme-card">
                <div className="vs-scheme-meta">
                  <StatusBadge tone="green" label={t("plist.open")} />
                  <StatusBadge tone="blue" icon="file" label={`${s.code.replace(/_/g, " ")} · ${t("plist.version", { version: s.version })}`} />
                </div>
                <h2 className="vs-card-title" style={{ marginBottom: 0 }}>
                  {s.name}
                </h2>
                <dl className="vs-kv">
                  <dt>
                    <VsIcon name="calendar" size={16} />
                  </dt>
                  <dd>
                    {t("plist.opens", { date: formatDate(s.effectiveFrom) })}
                    {" · "}
                    {s.effectiveTo ? t("plist.closes", { date: formatDate(s.effectiveTo) }) : t("plist.noClose")}
                  </dd>
                  <dt>
                    <VsIcon name="rupee" size={16} />
                  </dt>
                  <dd>{limit !== null ? t("plist.incomeLimit", { limit: formatAmount(limit) }) : t("plist.noIncomeLimit")}</dd>
                </dl>
                <div className="vs-scheme-foot">
                  <Link to={`/eligibility?scheme=${encodeURIComponent(s.code)}`} className="vs-btn vs-btn-primary vs-btn-sm">
                    {t("plist.check")}
                  </Link>
                  <Link to={`/schemes/${encodeURIComponent(s.code)}`} className="vs-btn vs-btn-secondary vs-btn-sm">
                    {t("plist.details")}
                    <span className="vs-sr-only">: {s.name}</span>
                  </Link>
                </div>
              </article>
            );
          })}
      </div>
    );
  return (
    <div className="vs-container">
      <PageHeading title={t("plist.title")} lead={t("plist.lead")} />
      <PageGuide purpose={t("g.plist.purpose")} canDo={[t("g.plist.do1"), t("g.plist.do2")]} next={t("g.plist.next")} />
      {body}
    </div>
  );
}
