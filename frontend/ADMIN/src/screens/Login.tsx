import { useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ApplicantRefusedError, useAuth } from "../auth/AuthProvider";
import { useI18n } from "../i18n";
import { errorRequestId, errorText } from "../i18n/errors";
import { Providers, STUDENT_PORTAL_URL, useShellProps } from "../layout";
import { Notice, PageHeading, SiteShell, useSubmitOnce, VsIcon } from "../shared";

/** Officer sign-in inside the public shell (UI redesign, Stage 1). */
export default function LoginScreen() {
  const props = useShellProps();
  return (
    <Providers>
      <SiteShell {...props}>
        <LoginBody />
      </SiteShell>
    </Providers>
  );
}

function LoginBody() {
  const i18n = useI18n();
  const { t } = i18n;
  const { login, signOutReason } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [refused, setRefused] = useState(false);
  const { run, pending } = useSubmitOnce(async () => {
    setError(null);
    setRefused(false);
    try {
      await login(email.trim(), password);
      setPassword("");
      navigate(from, { replace: true });
    } catch (e) {
      setPassword("");
      if (e instanceof ApplicantRefusedError) setRefused(true);
      else setError(e);
    }
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run();
  };

  const applicant = refused || signOutReason === "applicant";
  const requestId = error ? errorRequestId(error) : null;
  return (
    <div className="vs-container">
      <PageHeading title={t("olog.title")} lead={t("olog.lead")} />
      <div className="vs-two-col">
        <section className="vs-card vs-card-white" aria-labelledby="olog-form-title">
          <h2 id="olog-form-title" className="vs-card-title">{t("olog.submit")}</h2>
          <div aria-live="polite">
            {signOutReason === "expired" && !applicant && <Notice tone="amber" title={t("auth.expiredTitle")}>{t("auth.expiredText")}</Notice>}
            {applicant && <Notice tone="red" title={t("auth.applicantTitle")}>{t("auth.applicantText")}</Notice>}
            {error != null && <Notice tone="red" title={errorText(error, i18n)}>{requestId && t("common.requestId", { id: requestId })}</Notice>}
          </div>
          <form onSubmit={submit} className="vs-form-grid" style={{ gridTemplateColumns: "1fr", marginTop: "var(--vs-sp-4)" }}>
            <div className="vs-field">
              <label htmlFor="olog-email">{t("olog.email")}</label>
              <input id="olog-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="vs-field">
              <label htmlFor="olog-password">{t("olog.password")}</label>
              <input id="olog-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <button type="submit" className="vs-btn vs-btn-primary vs-btn-block" disabled={pending} aria-busy={pending}>
              {pending ? t("common.pleaseWait") : t("olog.submit")}
              <VsIcon name="arrowRight" size={18} />
            </button>
          </form>
          <p className="vs-field-hint" style={{ marginTop: "var(--vs-sp-3)" }}>{t("login.note")}</p>
        </section>
        <aside className="vs-card" aria-labelledby="olog-tips-title">
          <h2 id="olog-tips-title" className="vs-card-title">{t("olog.tipsTitle")}</h2>
          <ul className="vs-prose" style={{ paddingLeft: "1.2em" }}>
            <li>{t("olog.tip1")}</li>
            <li>{t("olog.tip2")}</li>
            <li>{t("olog.tip3")}</li>
            <li>{t("olog.tip4")}</li>
          </ul>
          <p style={{ marginTop: "var(--vs-sp-4)" }}>
            <a href={STUDENT_PORTAL_URL} className="vs-btn vs-btn-secondary vs-btn-sm">{t("olog.studentPortal")}</a>
          </p>
        </aside>
      </div>
    </div>
  );
}
