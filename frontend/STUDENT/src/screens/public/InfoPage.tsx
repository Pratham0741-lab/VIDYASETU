import { Link } from "react-router-dom";
import { useAuth } from "../../auth/AuthProvider";
import { useI18n, type MessageKey } from "../../i18n";
import { PageHeading } from "../../shared";

export type InfoTopic = "about" | "help" | "grievance" | "privacy" | "terms" | "accessibility";

/** Text with blank-line paragraphs and "- " list lines. */
function Prose({ text }: { text: string }) {
  const blocks = text.split(/\n\n+/);
  return (
    <div className="vs-prose">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        const items = lines.filter((l) => l.startsWith("- "));
        const lead = lines.filter((l) => !l.startsWith("- "));
        return (
          <div key={i} style={{ marginTop: i ? "var(--vs-sp-4)" : 0 }}>
            {lead.length > 0 && <p>{lead.join(" ")}</p>}
            {items.length > 0 && (
              <ul style={{ marginTop: lead.length ? "var(--vs-sp-2)" : 0 }}>
                {items.map((l) => (
                  <li key={l}>{l.slice(2)}</li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Static public information pages linked from the header and footer. */
export function InfoPage({ topic }: { topic: InfoTopic }) {
  const { t } = useI18n();
  const { status } = useAuth();
  return (
    <div className="vs-container">
      <PageHeading title={t(`info.${topic}.title` as MessageKey)} />
      <div className="vs-card vs-card-white">
        <Prose text={t(`info.${topic}.body` as MessageKey)} />
        {topic === "grievance" && (
          <p style={{ marginTop: "var(--vs-sp-5)" }}>
            <Link to={status === "signed-in" ? "/dashboard" : "/login"} className="vs-btn vs-btn-primary">
              {t("info.grievance.signIn")}
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

const FAQ = [1, 2, 3, 4, 5, 6, 7, 8] as const;

export function FaqPage() {
  const { t } = useI18n();
  return (
    <div className="vs-container">
      <PageHeading title={t("info.faqs.title")} />
      <div className="vs-card vs-card-white vs-prose">
        <dl className="vs-faq" style={{ margin: 0 }}>
          {FAQ.map((n) => (
            <div key={n}>
              <dt>{t(`faq.q${n}` as MessageKey)}</dt>
              <dd>{t(`faq.a${n}` as MessageKey)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
