import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import * as ep from "../../api/endpoints";
import { useAuth } from "../../auth/AuthProvider";
import { useI18n } from "../../i18n";
import { errorText } from "../../i18n/errors";
import { categoryLabel } from "../../i18n/labels";
import { ConfirmDialog, LoadingState, Notice, PageHeading, useToast, VsIcon, PageGuide } from "../../shared";

const PHONE = /^\+?[0-9][0-9 -]{5,19}$/;

/**
 * My Profile. The registration details are locked (they are what the
 * eligibility rules and officers check); the mobile number can be changed
 * here. Language is changed from the header. Corrections to locked details go
 * through a correction request on the consent and privacy page.
 */
export default function MyProfileScreen() {
  const i18n = useI18n();
  const { t, tk, formatDate, formatAmount } = i18n;
  const toast = useToast();
  const { profile, reloadProfile } = useAuth();
  const [phone, setPhone] = useState("");
  const [touched, setTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setPhone(profile?.phone ?? "");
  }, [profile?.phone]);

  if (!profile) return <LoadingState />;

  const trimmed = phone.trim();
  const invalid = trimmed !== "" && !PHONE.test(trimmed);
  const changed = trimmed !== (profile.phone ?? "");

  const rows: Array<[string, string]> = [
    [t("field.firstName"), `${profile.first_name} ${profile.last_name}`.trim()],
    [t("profile.email"), profile.email ?? t("common.notStated")],
    [t("field.category"), profile.category ? categoryLabel(i18n, profile.category) : t("common.notStated")],
    [t("field.gender"), profile.gender ? tk(`gender.${profile.gender}`, profile.gender) : t("common.notStated")],
    [t("field.dob"), profile.dob ? formatDate(profile.dob) : t("common.notStated")],
    [t("field.domicileState"), [profile.domicile_district, profile.domicile_state].filter(Boolean).join(", ") || t("common.notStated")],
    [t("field.annualIncome"), profile.annual_income && Number.isFinite(Number(profile.annual_income)) ? formatAmount(Number(profile.annual_income)) : t("common.notStated")],
    [t("profile.casteCert"), profile.caste_cert_number_masked ?? t("common.notStated")],
    [t("apply2.bankAccount"), profile.bank_account_masked ?? t("common.notStated")],
  ];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (invalid) document.getElementById("pf-phone")?.focus();
    if (invalid || !changed || trimmed === "") return;
    setConfirming(true);
  };

  return (
    <div className="screen-s2">
      <PageHeading title={t("nav.myProfile")} lead={t("profile.lead")} />
      <PageGuide purpose={t("g.profile.purpose")} canDo={[t("g.profile.do1"), t("g.profile.do2")]} next={t("g.profile.next")} />
      <div className="vs-two-col">
        <section className="vs-card vs-card-white" aria-labelledby="pf-details">
          <h2 id="pf-details" className="vs-card-title">
            {t("profile.details")}
          </h2>
          <dl className="vs-kv s2-locked">
            {rows.map(([k, v]) => (
              <div key={k} className="s2-kv-row">
                <dt>
                  <VsIcon name="shield" size={14} /> {k}
                </dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <p className="vs-field-hint s2-gap">{t("profile.lockedNote")}</p>
          <p>
            <Link to="/dashboard">{t("profile.correction")}</Link>
          </p>
        </section>
        <form className="vs-card" onSubmit={submit} noValidate aria-labelledby="pf-contact">
          <h2 id="pf-contact" className="vs-card-title">
            {t("profile.contact")}
          </h2>
          <div className="vs-field">
            <label htmlFor="pf-phone">{t("profile.mobile")}</label>
            <input
              id="pf-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              aria-invalid={touched && invalid}
              aria-describedby="pf-phone-hint"
              onChange={(e) => setPhone(e.target.value)}
            />
            <p id="pf-phone-hint" className={touched && invalid ? "vs-field-error" : "vs-field-hint"} role={touched && invalid ? "alert" : undefined}>
              {touched && invalid ? t("profile.mobileInvalid") : t("profile.mobileHint")}
            </p>
          </div>
          <button type="submit" className="vs-btn vs-btn-primary" disabled={!changed || trimmed === ""}>
            {t("profile.save")}
          </button>
          <div className="s2-gap">
            <Notice tone="blue" title={t("profile.languageTitle")}>
              {t("profile.languageText")}
            </Notice>
          </div>
        </form>
      </div>
      <ConfirmDialog
        open={confirming}
        title={t("profile.confirmTitle")}
        confirmLabel={t("profile.save")}
        errorText={(e) => errorText(e, i18n)}
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          await ep.updateProfile({ phone: trimmed });
          await reloadProfile();
          setConfirming(false);
          setTouched(false);
          toast.show(t("profile.saved"), "green");
        }}
      >
        <p>{t("profile.confirmText", { phone: trimmed })}</p>
      </ConfirmDialog>
    </div>
  );
}
