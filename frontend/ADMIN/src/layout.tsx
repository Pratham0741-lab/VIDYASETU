import { Component, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./auth/AuthProvider";
import { modulesFor, type ModuleId } from "./auth/permissions";
import { useI18n, type MessageKey } from "./i18n";
import {
  academicYearOf,
  Notice,
  SharedTextProvider,
  SignedInLayout,
  SiteShell,
  SubMenu,
  TabStrip,
  ToastProvider,
  useSharedText,
  UserInfoCard,
  type SiteLinks,
  type SubMenuItem,
  type TabItem,
  type VsIconName,
} from "./shared";

/** The student portal (separate app) hosts the public help pages. */
export const STUDENT_PORTAL_URL: string = (import.meta.env.VITE_STUDENT_PORTAL_URL as string | undefined) || "http://localhost:5173";

const page = (path: string) => `${STUDENT_PORTAL_URL.replace(/\/$/, "")}${path}`;

export const LINKS: SiteLinks = {
  home: "/",
  help: page("/help"),
  faqs: page("/faqs"),
  grievance: page("/grievance"),
  accessibility: page("/accessibility"),
  about: page("/about"),
  helpdesk: page("/help"),
  privacy: page("/privacy"),
  terms: page("/terms"),
};

/** Catches render errors so one broken screen never blanks the portal. */
class ScreenBoundary extends Component<{ children: ReactNode; title: string; text: string; resetKey: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false });
  }
  render() {
    if (this.state.failed) return <Notice tone="red" title={this.props.title}>{this.props.text}</Notice>;
    return this.props.children;
  }
}

/** "Jharkhand · Gumla", or "National scope" for officers without a state. */
export function useJurisdiction(): string {
  const { me } = useAuth();
  const { t } = useI18n();
  if (!me?.jurisdictionState) return t("shell.national");
  return [me.jurisdictionState, me.jurisdictionDistrict].filter(Boolean).join(" · ");
}

/** Shell props shared by the sign-in page and the signed-in layout. */
export function useShellProps() {
  const { lang, t, formatDate } = useI18n();
  const { changeLanguage } = useAuth();
  return {
    lang,
    onLanguage: changeLanguage,
    links: LINKS,
    academicYear: academicYearOf(),
    buildDate: formatDate(__BUILD_DATE__) || __BUILD_DATE__,
    subtitle: t("portal.subtitle"),
  };
}

export function Providers({ children }: { children: ReactNode }) {
  const { lang } = useI18n();
  return (
    <SharedTextProvider lang={lang}>
      <ToastProvider>{children}</ToastProvider>
    </SharedTextProvider>
  );
}

/**
 * Officer tabs mapped onto the existing modules (UI redesign, Stage 1).
 * Dashboard and Grievances arrive with Stages 3 and 4; each tab shows only
 * when the role holds the module's permission.
 */
const TABS: Array<{ key: MessageKey; icon: VsIconName; modules: ModuleId[] }> = [
  { key: "tab.applications", icon: "file", modules: ["scrutiny", "fraud"] },
  { key: "tab.awards", icon: "rupee", modules: ["selection"] },
  { key: "tab.schemes", icon: "edit", modules: ["studio"] },
  { key: "tab.reports", icon: "search", modules: ["analytics"] },
  { key: "tab.audit", icon: "shield", modules: ["audit"] },
];

export default function AppShell() {
  const props = useShellProps();
  const { t } = useI18n();
  const { me } = useAuth();
  const location = useLocation();
  const modules = modulesFor(me?.role);
  const tabs: TabItem[] = TABS.flatMap((tab) => {
    const first = tab.modules.find((m) => modules.includes(m));
    if (!first) return [];
    // A tab stays active on every module it groups.
    const active = tab.modules.some((m) => location.pathname.startsWith(`/${m}`));
    return [{ to: active ? location.pathname : `/${first}`, label: t(tab.key), icon: tab.icon }];
  });
  return (
    <Providers>
      <SiteShell {...props} tabs={tabs.length ? <TabStrip tabs={tabs} /> : undefined}>
        <SignedInLayout aside={<OfficerAside />}>
          <div className="officer-content">
            {modules.length === 0 && <Notice tone="grey" title={t("shell.noModules")} />}
            <ScreenBoundary title={t("common.crashTitle")} text={t("common.crashText")} resetKey={location.pathname}>
              <Outlet />
            </ScreenBoundary>
          </div>
        </SignedInLayout>
      </SiteShell>
    </Providers>
  );
}

/** Left column: who is signed in, and the current tab's section menu. */
function OfficerAside() {
  const { t } = useI18n();
  const { st } = useSharedText();
  const { me, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const jurisdiction = useJurisdiction();
  const modules = modulesFor(me?.role);
  const roleLabel = me ? t(`role.${me.role}` as MessageKey) : null;
  const signOut = async () => {
    await logout();
    navigate("/login");
  };
  const current = TABS.find((tab) => tab.modules.some((m) => location.pathname.startsWith(`/${m}`)));
  const items: SubMenuItem[] = (current?.modules ?? [])
    .filter((m) => modules.includes(m))
    .map((m) => ({ to: `/${m}`, label: t(`module.${m}` as MessageKey) }));
  return (
    <>
      <UserInfoCard
        rows={[
          { label: st("user.name"), value: me?.name?.trim() || null },
          { label: st("user.role"), value: roleLabel },
          { label: st("user.jurisdiction"), value: jurisdiction },
          ...(me?.institution_code ? [{ label: st("user.institution"), value: me.institution_code }] : []),
          // The officer profile does not include a mobile number.
          { label: st("user.mobile"), value: null },
        ]}
        onSignOut={() => void signOut()}
      />
      {current && items.length > 0 && <SubMenu title={t(current.key)} items={items} />}
    </>
  );
}
