import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { I18nProvider, useI18n } from "./i18n";
import { PublicLayout, StudentLayout } from "./portal";
import { PageAccess } from "./shared";
import ConsentScreen from "./screens/Consent";
import DeficiencyScreen from "./screens/Deficiencies";
import LoginScreen from "./screens/Login";
import RegisterScreen from "./screens/Register";
import SchemeDetailScreen from "./screens/SchemeDetail";
import EligibilityScreen from "./screens/public/Eligibility";
import HomeScreen from "./screens/public/Home";
import { FaqPage, InfoPage } from "./screens/public/InfoPage";
import SchemeListScreen from "./screens/public/SchemeList";
import TrackScreen from "./screens/public/Track";
import UiKitScreen from "./screens/public/UiKit";
import MeritScreen from "./screens/Result";
import ApplicationStatusScreen from "./screens/student/ApplicationStatus";
import ApplyWizardScreen from "./screens/student/ApplyWizard";
import GrievancesScreen from "./screens/student/Grievances";
import HubScreen from "./screens/student/Hub";
import MyApplicationsScreen from "./screens/student/MyApplications";
import MyDocumentsScreen from "./screens/student/MyDocuments";
import MyProfileScreen from "./screens/student/MyProfile";
import RenewalScreen from "./screens/student/Renewal";

/**
 * Signed-in routes. While the session is being restored (page refresh) the
 * guard waits instead of redirecting, so a refresh keeps the user on the
 * same screen.
 */
function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { t } = useI18n();
  const location = useLocation();
  if (status === "loading") return <div className="vs-container" style={{ padding: "2rem 1rem" }}><p role="status">{t("auth.checking")}</p></div>;
  if (status !== "signed-in") return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

/** Login and register are for signed-out visitors only. */
function AnonymousOnly({ children, next = "/dashboard" }: { children: ReactNode; next?: string }) {
  const { status } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? next;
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
            {/* UI redesign, Stage 1: public pages (no tabs). */}
            <Route element={<PublicLayout />}>
              <Route index element={<HomeScreen />} />
              <Route path="schemes" element={<SchemeListScreen />} />
              <Route path="schemes/:code" element={<SchemeDetailScreen />} />
              <Route path="students" element={<HubScreen />} />
              <Route path="eligibility" element={<EligibilityScreen />} />
              <Route path="track" element={<TrackScreen />} />
              <Route path="faqs" element={<FaqPage />} />
              <Route path="about" element={<InfoPage topic="about" />} />
              <Route path="help" element={<InfoPage topic="help" />} />
              <Route path="grievance" element={<InfoPage topic="grievance" />} />
              <Route path="privacy" element={<InfoPage topic="privacy" />} />
              <Route path="terms" element={<InfoPage topic="terms" />} />
              <Route path="accessibility" element={<InfoPage topic="accessibility" />} />
              <Route path="ui-kit" element={<UiKitScreen />} />
              <Route path="login" element={<AnonymousOnly><LoginScreen /></AnonymousOnly>} />
              <Route path="register" element={<AnonymousOnly next="/consent"><RegisterScreen /></AnonymousOnly>} />
              <Route path="consent" element={<RequireAuth><ConsentScreen /></RequireAuth>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
            {/* Signed-in pages: tabs, User Information, section menu. */}
            <Route element={<RequireAuth><StudentLayout /></RequireAuth>}>
              <Route path="dashboard" element={<MyApplicationsScreen />} />
              <Route path="applications/:id" element={<ApplicationStatusScreen />} />
              <Route path="apply" element={<ApplyWizardScreen />} />
              <Route path="documents" element={<MyDocumentsScreen />} />
              <Route path="profile" element={<MyProfileScreen />} />
              <Route path="grievances" element={<GrievancesScreen />} />
              <Route path="renewal" element={<RenewalScreen />} />
              <Route path="deficiencies" element={<DeficiencyScreen />} />
              <Route path="result" element={<MeritScreen />} />
              <Route path="my/faqs" element={<FaqPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </I18nProvider>
  );
}
