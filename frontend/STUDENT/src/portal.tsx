import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./auth/AuthProvider";
import ErrorBoundary from "./ErrorBoundary";
import { useI18n } from "./i18n";
import {
  academicYearOf,
  maskMobile,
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
  type TabItem,
} from "./shared";

/**
 * UI redesign, Stage 1: the student portal's shell (shared design system).
 * Public pages get the top strip, header and footer; signed-in pages add the
 * section tabs and the left column (User Information + section menu).
 */
export const LINKS: SiteLinks = {
  home: "/",
  help: "/help",
  faqs: "/faqs",
  grievance: "/grievance",
  accessibility: "/accessibility",
  about: "/about",
  helpdesk: "/help",
  privacy: "/privacy",
  terms: "/terms",
};

/** The officer portal (separate app). */
export const OFFICER_PORTAL_URL: string = import.meta.env.VITE_OFFICER_PORTAL_URL || "http://localhost:5174";

function useShellProps() {
  const { lang, formatDate } = useI18n();
  const { changeLanguage } = useAuth();
  return {
    lang,
    onLanguage: changeLanguage,
    links: LINKS,
    academicYear: academicYearOf(),
    buildDate: formatDate(__BUILD_DATE__) || __BUILD_DATE__,
  };
}

function HeaderActions() {
  const { t } = useI18n();
  const { status } = useAuth();
  if (status === "signed-in") {
    return (
      <Link to="/dashboard" className="vs-btn vs-btn-primary vs-btn-sm">
        <VsIcon name="user" size={18} />
        {t("header.myAccount")}
      </Link>
    );
  }
  return (
    <>
      <Link to="/login" className="vs-btn vs-btn-secondary vs-btn-sm">
        {t("header.signIn")}
      </Link>
      <Link to="/register" className="vs-btn vs-btn-primary vs-btn-sm">
        {t("header.registerBtn")}
      </Link>
    </>
  );
}

/** Wraps a shell with the language and toast providers the shared parts need. */
function Providers({ children }: { children: React.ReactNode }) {
  const { lang } = useI18n();
  return (
    <SharedTextProvider lang={lang}>
      <ToastProvider>{children}</ToastProvider>
    </SharedTextProvider>
  );
}

/** Public pages: no tabs, no left column. */
export function PublicLayout() {
  const props = useShellProps();
  const location = useLocation();
  return (
    <Providers>
      <SiteShell {...props} headerActions={<HeaderActions />}>
        <ErrorBoundary key={location.pathname}>
          <Outlet />
        </ErrorBoundary>
      </SiteShell>
    </Providers>
  );
}

/** Signed-in pages: tabs, User Information card, section menu, content. */
export function StudentLayout() {
  const props = useShellProps();
  const { t } = useI18n();
  const location = useLocation();
  const tabs: TabItem[] = [
    { to: "/dashboard", label: t("nav.myApplications"), icon: "file" },
    { to: "/apply", label: t("nav.applyTab"), icon: "edit" },
    { to: "/documents", label: t("nav.myDocuments"), icon: "download" },
    { to: "/profile", label: t("nav.myProfile"), icon: "user" },
    { to: "/grievances", label: t("nav.grievanceTab"), icon: "megaphone" },
    { to: "/my/faqs", label: t("nav.faqsTab"), icon: "help" },
  ];
  return (
    <Providers>
      <SiteShell {...props} headerActions={<HeaderActions />} tabs={<TabStrip tabs={tabs} />}>
        <SignedInLayout aside={<StudentAside />}>
          <ErrorBoundary key={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </SignedInLayout>
      </SiteShell>
    </Providers>
  );
}

/** Left column: who is signed in, and the Applications section menu. */
function StudentAside() {
  const { t } = useI18n();
  const { st } = useSharedText();
  const { profile, logout } = useAuth();
  const navigate = useNavigate();
  const name = profile ? `${profile.first_name} ${profile.last_name}`.trim() : null;
  const signOut = async () => {
    await logout();
    navigate("/");
  };
  return (
    <>
      <UserInfoCard
        rows={[
          { label: st("user.name"), value: name },
          { label: st("user.id"), value: profile ? profile.applicant_id.slice(0, 8).toUpperCase() : null },
          { label: st("user.mobile"), value: maskMobile(profile?.phone) },
          { label: st("user.role"), value: t("user.roleStudent") },
          { label: t("user.district"), value: [profile?.domicile_district, profile?.domicile_state].filter(Boolean).join(", ") || null },
        ]}
        onSignOut={() => void signOut()}
      />
      <SubMenu
        title={t("nav.applicationsMenu")}
        items={[
          { to: "/dashboard", label: t("nav.myApplications") },
          { to: "/deficiencies", label: t("nav.returned") },
          { to: "/result", label: t("nav.resultTab") },
          { to: "/renewal", label: t("nav.renewalTab") },
        ]}
      />
    </>
  );
}
