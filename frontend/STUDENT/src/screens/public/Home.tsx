import { Link } from "react-router-dom";
import { useAuth } from "../../auth/AuthProvider";
import { useI18n, type MessageKey } from "../../i18n";
import { errorRequestId } from "../../i18n/errors";
import { OFFICER_PORTAL_URL } from "../../portal";
import { latestVersions, useSchemeList } from "../../schemes";
import { EmptyState, ErrorState, LoadingState, VsIcon, type VsIconName } from "../../shared";

/** Public landing page (UI redesign, Stage 1). */
export default function HomeScreen() {
  const { t } = useI18n();
  const { status } = useAuth();
  const signedIn = status === "signed-in";
  return (
    <>
      <section className="vs-hero" aria-labelledby="home-title">
        <div className="vs-container vs-hero-inner">
          <div>
            <h1 id="home-title">{t("home.title")}</h1>
            <p className="vs-hero-lead">{t("home.lead")}</p>
            <div className="vs-hero-actions">
              <Link to={signedIn ? "/apply" : "/register"} className="vs-btn vs-btn-accent">
                {t("home.ctaApply")}
                <VsIcon name="arrowRight" size={18} />
              </Link>
              <Link to="/eligibility" className="vs-btn vs-btn-secondary">
                {t("home.ctaEligibility")}
              </Link>
            </div>
          </div>
          <div className="vs-hero-panel">
            <h2>{t("home.panelTitle")}</h2>
            <ul>
              {(["home.panel1", "home.panel2", "home.panel3", "home.panel4"] as const).map((k) => (
                <li key={k}>
                  <VsIcon name="check" size={18} />
                  <span>{t(k)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <div className="vs-container">
        <section className="vs-section" aria-labelledby="roles-title">
          <h2 id="roles-title" className="vs-section-title">
            {t("home.rolesTitle")}
          </h2>
          <div className="vs-tiles">
            <RoleTile
              icon="graduation"
              title={t("home.students")}
              text={t("home.studentsText")}
              links={[
                ["/register", t("home.register")],
                ["/login", t("home.login")],
                ["/eligibility", t("home.eligibility")],
                [signedIn ? "/dashboard" : "/login", t("home.status")],
              ]}
            />
            <RoleTile
              icon="building"
              title={t("home.officers")}
              text={t("home.officersText")}
              links={[[OFFICER_PORTAL_URL, t("home.officerLogin"), t("home.officerNote")]]}
            />
            <RoleTile
              icon="globe"
              title={t("home.public")}
              text={t("home.publicText")}
              links={[
                ["/schemes", t("home.schemes")],
                ["/eligibility", t("home.eligibility")],
                ["/track", t("home.track")],
                ["/faqs", t("home.faqs")],
              ]}
            />
          </div>
        </section>

        <section className="vs-section" aria-labelledby="how-title">
            <h2 id="how-title" className="vs-section-title">
              {t("home.howTitle")}
            </h2>
            <ol className="vs-steps4">
              {(
                [
                  ["user", "home.how1", "home.how1Text"],
                  ["edit", "home.how2", "home.how2Text"],
                  ["shield", "home.how3", "home.how3Text"],
                  ["rupee", "home.how4", "home.how4Text"],
                ] as Array<[VsIconName, MessageKey, MessageKey]>
              ).map(([icon, title, text]) => (
                <li key={title}>
                  <h3>
                    <VsIcon name={icon} size={18} />
                    {t(title)}
                  </h3>
                  <p>{t(text)}</p>
                </li>
              ))}
            </ol>
        </section>
        <div className="vs-section">
          <Announcements />
        </div>
      </div>
    </>
  );
}

function RoleTile({
  icon,
  title,
  text,
  links,
}: {
  icon: VsIconName;
  title: string;
  text: string;
  links: Array<[string, string, string?]>;
}) {
  return (
    <section className="vs-tile">
      <span className="vs-tile-icon" aria-hidden="true">
        <VsIcon name={icon} size={24} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      <ul>
        {links.map(([to, label, note]) => (
          <li key={label}>
            {/^https?:/.test(to) ? (
              <a href={to}>
                <VsIcon name="chevronRight" size={16} />
                <span>
                  {label}
                  {note && <span className="vs-sr-only"> ({note})</span>}
                </span>
              </a>
            ) : (
              <Link to={to}>
                <VsIcon name="chevronRight" size={16} />
                <span>{label}</span>
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Notices built from the open schemes' own dates (GET /schemes). */
function Announcements() {
  const { t, formatDate, lang } = useI18n();
  const { schemes, error } = useSchemeList();
  const chip = (iso: string) => {
    const d = new Date(iso);
    const month = d.toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", { month: "short" });
    return (
      <span className="vs-date-chip" aria-hidden="true">
        <strong>{d.getDate()}</strong>
        {month} {d.getFullYear()}
      </span>
    );
  };
  let body;
  if (error && !schemes) body = <ErrorState reference={errorRequestId(error)} />;
  else if (!schemes) body = <LoadingState />;
  else {
    const items = latestVersions(schemes).flatMap((s) => {
      const open = {
        key: `${s.scheme_code}-open`,
        date: s.effective_from,
        title: t("home.announceOpen", { scheme: s.scheme_name }),
        text: t("home.announceOpenText", { version: s.version_no, from: formatDate(s.effective_from) }),
      };
      const close = s.effective_to
        ? [
            {
              key: `${s.scheme_code}-close`,
              date: s.effective_to,
              title: t("home.announceClose", { scheme: s.scheme_name }),
              text: t("home.announceCloseText", { to: formatDate(s.effective_to) }),
            },
          ]
        : [];
      return [open, ...close];
    });
    items.sort((a, b) => b.date.localeCompare(a.date));
    body = items.length ? (
      <ul>
        {items.map((i) => (
          <li key={i.key}>
            {chip(i.date)}
            <div>
              <p className="vs-announce-title">{i.title}</p>
              <p className="vs-announce-text">
                <span className="vs-sr-only">{formatDate(i.date)}. </span>
                {i.text}
              </p>
            </div>
          </li>
        ))}
      </ul>
    ) : (
      <EmptyState title={t("home.announceEmpty")} icon="megaphone" />
    );
  }
  return (
    <section className="vs-announce" aria-labelledby="announce-title">
      <div className="vs-announce-head">
        <VsIcon name="megaphone" />
        <h2 id="announce-title">{t("home.announceTitle")}</h2>
      </div>
      {body}
      <p style={{ padding: "var(--vs-sp-3) var(--vs-sp-4)", borderTop: "1px solid var(--vs-border)" }}>
        <Link to="/schemes">{t("home.announceAll")}</Link>
      </p>
    </section>
  );
}
