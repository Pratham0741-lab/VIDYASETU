import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { can, modulesFor, type Permission } from "./auth/permissions";
import { I18nProvider, useI18n } from "./i18n";
import AppShell from "./layout";
import { PageAccess } from "./shared";
import LoginScreen from "./screens/Login";
import AnalyticsScreen from "./screens/Analytics";
import AuditInspector from "./screens/Audit";
import SchemeStudio from "./screens/SchemeStudio";
import FraudPanel from "./screens/Fraud";
import ScrutinyWorkspace from "./screens/Scrutiny";
import SelectionDashboard from "./screens/Selection";
import OfficerDashboard from "./screens/officer/Dashboard";
import ApplicationsScreen from "./screens/officer/Applications";
import ApplicationView from "./screens/officer/ApplicationView";
import NotificationsScreen from "./screens/officer/Notifications";
import UnassignedScreen from "./screens/officer/Unassigned";
import AwardsScreen from "./screens/s4/Awards";
import GrievancesScreen from "./screens/s4/Grievances";
import RenewalsScreen from "./screens/s4/Renewals";
import AuditActivityScreen from "./screens/s4/AuditActivity";
import ReportsScreen from "./screens/s4/Reports";

/**
 * Signed-in routes. While the session is being restored (page refresh) the
 * guard waits instead of redirecting, so a refresh keeps the officer on the
 * same screen.
 */
function RequireAuth({ children }: { children: ReactNode }) {
  const { status, signOutReason } = useAuth();
  const { t } = useI18n();
  const location = useLocation();
  if (status === "loading") return <div className="login-page"><p className="muted">{t("auth.checking")}</p></div>;
  // Only an expired session (or a first visit) returns to the same screen; an explicit logout starts fresh.
  if (status !== "signed-in") return <Navigate to="/login" replace state={signOutReason === null && location.key !== "default" ? undefined : { from: location.pathname + location.search }} />;
  return <>{children}</>;
}

/** A module route: roles without its permission go to their first module. */
function RequireModule({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { me } = useAuth();
  if (!can(me?.role, permission)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function Home() {
  const { me } = useAuth();
  // Reviewers (including the Ministry, which can also author schemes) start on their dashboard.
  const modules = modulesFor(me?.role);
  if (modules.includes("scrutiny")) return <Navigate to="/dashboard" replace />;
  // Auditors start on the activity log and integrity check.
  if (can(me?.role, "audit.verify")) return <Navigate to="/audit" replace />;
  const first = modules[0];
  return first ? <Navigate to={`/${first}`} replace /> : null;
}

function AnonymousOnly({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";
  if (status === "signed-in") return <Navigate to={from} replace />;
  return <>{children}</>;
}

/** Tab titles, focus after a page change, and invalid-field marks (shared). */
function PageAccessTexts() {
  const { t } = useI18n();
  return <PageAccess siteName={t("shell.siteName")} />;
}

export default function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <BrowserRouter>
          <PageAccessTexts />
          <Routes>
            <Route path="login" element={<AnonymousOnly><LoginScreen /></AnonymousOnly>} />
            <Route element={<RequireAuth><AppShell /></RequireAuth>}>
              <Route index element={<Home />} />
              <Route path="dashboard" element={<RequireModule permission="module.scrutiny"><OfficerDashboard /></RequireModule>} />
              <Route path="applications" element={<RequireModule permission="module.scrutiny"><ApplicationsScreen /></RequireModule>} />
              <Route path="applications/:id" element={<RequireModule permission="module.scrutiny"><ApplicationView /></RequireModule>} />
              <Route path="unassigned/:kind" element={<RequireModule permission="worklist.unassigned"><UnassignedScreen /></RequireModule>} />
              <Route path="notifications" element={<RequireModule permission="module.notifications"><NotificationsScreen /></RequireModule>} />
              <Route path="scrutiny" element={<RequireModule permission="module.scrutiny"><ScrutinyWorkspace /></RequireModule>} />
              <Route path="fraud" element={<RequireModule permission="module.fraud"><FraudPanel /></RequireModule>} />
              <Route path="selection" element={<RequireModule permission="module.selection"><SelectionDashboard /></RequireModule>} />
              <Route path="audit" element={<RequireModule permission="audit.verify"><AuditActivityScreen /></RequireModule>} />
              <Route path="audit/access" element={<RequireModule permission="audit.logs"><AuditInspector /></RequireModule>} />
              <Route path="awards" element={<RequireModule permission="module.selection"><AwardsScreen /></RequireModule>} />
              <Route path="reports" element={<RequireModule permission="analytics.core"><ReportsScreen /></RequireModule>} />
              <Route path="grievances" element={<RequireModule permission="module.grievances"><GrievancesScreen /></RequireModule>} />
              <Route path="renewals" element={<RequireModule permission="module.renewals"><RenewalsScreen /></RequireModule>} />
              <Route path="studio" element={<RequireModule permission="module.studio"><SchemeStudio /></RequireModule>} />
              <Route path="analytics" element={<RequireModule permission="module.analytics"><AnalyticsScreen /></RequireModule>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </I18nProvider>
  );
}
