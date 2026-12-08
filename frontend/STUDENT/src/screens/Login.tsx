import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { NotApplicantError, useAuth } from "../auth/AuthProvider";
import { useI18n } from "../i18n";
import { errorRequestId, errorText } from "../i18n/errors";
import { OFFICER_PORTAL_URL } from "../portal";
import { Notice, PageHeading, useSubmitOnce, VsIcon } from "../shared";

/**
 * Student sign-in. The API supports one method (email and password), so the
 * method strip has a single tab; others would appear beside it.
 */
export default function LoginScreen() {
  const i18n = useI18n();
  const { t } = i18n;
  const { login, signOutReason } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/dashboard";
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
      if (e instanceof NotApplicantError) setRefused(true);
      else setError(e);
    }
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };

  const notApplicant = refused || signOutReason === "not-applicant";
  const ref = errorRequestId(error);
  return (
    <div className="vs-container">
      <PageHeading title={t("login.title")} lead={t("login.description")} />
      <div className="vs-two-col">
        <section className="vs-card vs-card-white" aria-labelledby="login-heading">
          <div className="s2-method-tabs" role="tablist" aria-label={t("login.methods")}>
            <button type="button" role="tab" id="tab-email" aria-selected="true" aria-controls="panel-email" className="is-active">
              {t("login.methodEmail")}
            </button>
          </div>
          <div id="panel-email" role="tabpanel" aria-labelledby="tab-email">
            <h2 id="login-heading" className="vs-card-title">
              {t("login.heading")}
            </h2>
            {signOutReason === "expired" && !notApplicant && (
              <div className="s2-gap">
                <Notice tone="amber" title={t("auth.expiredTitle")}>
                  {t("auth.expiredText")}
                </Notice>
              </div>
            )}
            {notApplicant && (
              <div className="s2-gap">
                <Notice tone="red" title={t("auth.notApplicantTitle")}>
                  <p>{t("auth.notApplicantText")}</p>
                  <p>
                    <a href={OFFICER_PORTAL_URL}>{t("login.officerPortal")}</a>
                  </p>
                </Notice>
              </div>
            )}
            {error ? (
              <div className="s2-gap" id="login-error">
                <Notice tone="red" title={t("login.failed")}>
                  <p>{errorText(error, i18n)}</p>
                  {ref && <p className="vs-field-hint">{t("login.reference", { id: ref })}</p>}
                </Notice>
              </div>
            ) : null}
            <form onSubmit={submit} aria-describedby={error ? "login-error" : undefined}>
              <div className="vs-field">
                <label htmlFor="login-email">{t("field.email")}</label>
                <input id="login-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="vs-field">
                <label htmlFor="login-password">{t("field.password")}</label>
                <input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <div className="s2-form-actions">
                <button type="submit" className="vs-btn vs-btn-primary" disabled={pending} aria-busy={pending}>
                  {t("login.submit")}
                  <VsIcon name="arrowRight" size={18} />
                </button>
                <Link to="/register" className="vs-btn vs-btn-secondary">
                  {t("login.toRegister")}
                </Link>
              </div>
            </form>
          </div>
        </section>
        <aside className="vs-card" aria-labelledby="login-tips">
          <h2 id="login-tips" className="vs-card-title">
            {t("login.tipsTitle")}
          </h2>
          <ul className="s2-tips">
            {(["login.tip1", "login.tip2", "login.tip3", "login.tip4"] as const).map((k) => (
              <li key={k}>
                <VsIcon name="check" size={18} />
                <span>{t(k)}</span>
              </li>
            ))}
          </ul>
          <h3 className="s2-subtitle">{t("login.newTitle")}</h3>
          <p>{t("login.newText")}</p>
          <p className="s2-actions">
            <Link to="/register" className="vs-btn vs-btn-secondary vs-btn-sm">
              {t("header.registerBtn")}
            </Link>
          </p>
        </aside>
      </div>
    </div>
  );
}
