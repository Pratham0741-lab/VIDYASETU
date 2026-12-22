import { Link } from "react-router-dom";
import { useAuth } from "../../auth/AuthProvider";
import { useI18n, type MessageKey } from "../../i18n";
import { PageHeading, VsIcon, type VsIconName, PageGuide } from "../../shared";

interface Card {
  key: string;
  icon: VsIconName;
  title: MessageKey;
  text: MessageKey;
  to: string;
}

/** Students hub: one card per thing a student comes here to do. */
export default function HubScreen() {
  const { t } = useI18n();
  const { status } = useAuth();
  const signedIn = status === "signed-in";
  const cards: Card[] = [
    { key: "register", icon: "user", title: "hub.register", text: "hub.registerText", to: signedIn ? "/dashboard" : "/register" },
    { key: "login", icon: "logout", title: "hub.login", text: "hub.loginText", to: signedIn ? "/dashboard" : "/login" },
    { key: "schemes", icon: "graduation", title: "hub.schemes", text: "hub.schemesText", to: "/schemes" },
    { key: "eligibility", icon: "check", title: "hub.eligibility", text: "hub.eligibilityText", to: "/eligibility" },
    { key: "status", icon: "search", title: "hub.status", text: "hub.statusText", to: signedIn ? "/dashboard" : "/track" },
    { key: "payment", icon: "rupee", title: "hub.payment", text: "hub.paymentText", to: "/track" },
    { key: "grievance", icon: "megaphone", title: "hub.grievance", text: "hub.grievanceText", to: signedIn ? "/grievances" : "/grievance" },
    { key: "faqs", icon: "help", title: "hub.faqs", text: "hub.faqsText", to: "/faqs" },
  ];
  return (
    <div className="vs-container">
      <PageHeading title={t("hub.title")} lead={t("hub.lead")} />
      <PageGuide purpose={t("g.hub.purpose")} canDo={[t("g.hub.do1"), t("g.hub.do2")]} next={t("g.hub.next")} />
      <ul className="vs-tiles s2-hub">
        {cards.map((c) => (
          <li key={c.key}>
            <Link to={c.to} className="vs-tile s2-hub-card">
              <span className="vs-tile-icon" aria-hidden="true">
                <VsIcon name={c.icon} size={22} />
              </span>
              <span className="s2-hub-title">{t(c.title)}</span>
              <span className="s2-hub-text">{t(c.text)}</span>
              <span className="s2-hub-go" aria-hidden="true">
                <VsIcon name="arrowRight" size={18} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
