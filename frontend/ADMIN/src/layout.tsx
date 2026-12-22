import { Component, useEffect, useState, type ReactNode } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import * as ep from "./api/endpoints";
import { useAuth } from "./auth/AuthProvider";
import { can, modulesFor, type Permission } from "./auth/permissions";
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
  VsIcon,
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
 * Officer tabs (UI Stage 3). Each tab groups pages and shows only when the
 * role holds the permission of at least one of them; it leads to the first
 * page the role may open. Grievances arrive with Stage 4.
 */
interface TabDef {
  key: MessageKey;
  icon: VsIconName;
  pages: Array<{ to: string; label: MessageKey; permission: Permission }>;
}
const TABS: TabDef[] = [
  { key: "tab.dashboard", icon: "clock", pages: [{ to: "/dashboard", label: "tab.dashboard", permission: "module.scrutiny" }] },
  {
    key: "tab.applications",
    icon: "file",
    pages: [
      { to: "/applications", label: "sub.allApplications", permission: "module.scrutiny" },
      { to: "/unassigned/district", label: "sub.unassigned", permission: "worklist.unassigned" },
      { to: "/scrutiny", label: "sub.documentQueue", permission: "module.scrutiny" },
      { to: "/fraud", label: "module.fraud", permission: "module.fraud" },
    ],
  },
  {
    key: "tab.awards",
    icon: "rupee",
    pages: [
      { to: "/awards", label: "sub.awards", permission: "module.selection" },
      { to: "/selection", label: "sub.listApprovals", permission: "module.selection" },
      { to: "/renewals", label: "sub.renewals", permission: "module.renewals" },
    ],
  },
  { key: "tab.schemes", icon: "edit", pages: [{ to: "/studio", label: "module.studio", permission: "module.studio" }] },
  {
    key: "tab.reports",
    icon: "search",
    pages: [
      { to: "/reports", label: "sub.reports", permission: "analytics.core" },
      { to: "/analytics", label: "sub.analytics", permission: "module.analytics" },
    ],
  },
  {
    key: "tab.audit",
    icon: "shield",
    pages: [
      { to: "/audit", label: "sub.auditActivity", permission: "audit.verify" },
      { to: "/audit/access", label: "sub.auditAccess", permission: "audit.logs" },
    ],
  },
  { key: "tab.grievances", icon: "megaphone", pages: [{ to: "/grievances", label: "tab.grievances", permission: "module.grievances" }] },
];

/** The first path segment of a page ("/unassigned/district" -> "/unassigned"). */
const root = (to: string) => `/${to.split("/")[1]}`;
const isIn = (tab: TabDef, path: string) => tab.pages.some((p) => path === root(p.to) || path.startsWith(`${root(p.to)}/`));

/** Fired after notifications are marked read, so the number in the header is counted again. */
export const NOTIFICATIONS_CHANGED = "vidyasetu:notifications-changed";

/** Header link to the officer's notifications, with how many are not read (counted again on every page change). */
function NotificationsLink() {
  const { t, formatNumber } = useI18n();
  const { pathname } = useLocation();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let live = true;
    // The number is a convenience: when it cannot be read, the link stays without one.
    const load = () => void ep.listNotifications(true).then((r) => live && setUnread(r.count), () => live && setUnread(0));
    load();
    window.addEventListener(NOTIFICATIONS_CHANGED, load);
    return () => {
      live = false;
      window.removeEventListener(NOTIFICATIONS_CHANGED, load);
    };
  }, [pathname]);
  const shown = `${formatNumber(unread)}${unread >= ep.NOTIFICATIONS_PAGE ? "+" : ""}`;
  return (
    <Link to="/notifications" className="vs-btn vs-btn-secondary vs-btn-sm" aria-current={pathname === "/notifications" ? "page" : undefined}>
      <VsIcon name="bell" size={18} />
      {t("nt.title")}
      {unread > 0 && (
        <>
          <span className="o3-count" aria-hidden="true">{shown}</span>
          <span className="vs-sr-only">{t("nt.count", { n: shown })}</span>
        </>
      )}
    </Link>
  );
}

export default function AppShell() {
  const props = useShellProps();
  const { t } = useI18n();
  const { me } = useAuth();
  const location = useLocation();
  const modules = modulesFor(me?.role);
  const tabs: TabItem[] = TABS.flatMap((tab) => {
    const first = tab.pages.find((p) => can(me?.role, p.permission));
    if (!first) return [];
    // A tab stays active on every page it groups.
    return [{ to: isIn(tab, location.pathname) ? location.pathname : first.to, label: t(tab.key), icon: tab.icon }];
  });
  return (
    <Providers>
      <SiteShell {...props} headerActions={can(me?.role, "module.notifications") ? <NotificationsLink /> : undefined} tabs={tabs.length ? <TabStrip tabs={tabs} /> : undefined}>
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
  const roleLabel = me ? t(`role.${me.role}` as MessageKey) : null;
  const signOut = async () => {
    await logout();
    navigate("/login");
  };
  const current = TABS.find((tab) => isIn(tab, location.pathname));
  const items: SubMenuItem[] = (current?.pages ?? []).filter((p) => can(me?.role, p.permission)).map((p, _, all) => ({
    to: p.to,
    label: t(p.label),
    // "/audit" is not the current page while its neighbour "/audit/access" is.
    end: all.some((other) => other.to.startsWith(`${p.to}/`)),
  }));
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
      {current && items.length > 1 && <SubMenu title={t(current.key)} items={items} />}
    </>
  );
}
