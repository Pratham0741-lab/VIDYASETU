import { useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { EligibilityCheck, SchemeResult } from "../../api/responses";
import { useAuth } from "../../auth/AuthProvider";
import { useI18n } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import { categoryLabel } from "../../i18n/labels";
import { allResults, incomeLimit, optionsFor, useSchemeCatalogue } from "../../schemes";
import {
  ErrorState,
  LoadingState,
  Notice,
  PageHeading,
  StatusBadge,
  useSubmitOnce,
  VsIcon,
  type StatusTone, PageGuide
} from "../../shared";

const TONE: Record<string, StatusTone> = { ELIGIBLE: "green", INELIGIBLE: "red", INDETERMINATE: "amber" };

/** Public eligibility checker (UI redesign, Stage 1). Nothing entered is stored. */
export default function EligibilityScreen() {
  const i18n = useI18n();
  const { t, tk, formatAmount } = i18n;
  const { status } = useAuth();
  const [params] = useSearchParams();
  const preselected = params.get("scheme");
  const { schemes, error: loadError, retry } = useSchemeCatalogue();
  const [category, setCategory] = useState("");
  const [income, setIncome] = useState("");
  const [level, setLevel] = useState("");
  const [check, setCheck] = useState<EligibilityCheck | null>(null);
  const [error, setError] = useState<unknown>(null);

  const categories = useMemo(() => optionsFor(schemes ?? [], "category"), [schemes]);
  const levels = useMemo(() => optionsFor(schemes ?? [], "education_level"), [schemes]);

  const { run, pending } = useSubmitOnce(async () => {
    const applicant: Record<string, unknown> = {};
    if (category) applicant.category = category;
    if (income) applicant.family_income_annual = Number(income);
    if (level) applicant.education_level = level;
    setError(null);
    try {
      setCheck(await ep.checkEligibility(applicant));
    } catch (e) {
      setError(e);
    }
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };

  const ruleText = (r: SchemeResult, rule: { message_key: string | null; explanation: string }) => {
    const limit = incomeLimit(schemes?.find((s) => s.code === r.scheme_code)?.form ?? null);
    const vars = {
      scheme: r.scheme_name,
      income: income ? formatAmount(Number(income)) : "",
      limit: limit !== null ? formatAmount(limit) : "",
    };
    return rule.message_key ? tk(`rule.${rule.message_key}`, rule.explanation, vars) : rule.explanation;
  };
  const results = check
    ? allResults(check).sort(
        (a, b) => Number(b.scheme_code === preselected) - Number(a.scheme_code === preselected) || a.scheme_name.localeCompare(b.scheme_name),
      )
    : [];
  const outcomeLabel = (o: string) => (o === "ELIGIBLE" ? t("elig.eligible") : o === "INELIGIBLE" ? t("elig.notEligible") : t("elig.maybe"));

  return (
    <div className="vs-container">
      <PageHeading title={t("elig.title")} lead={t("elig.lead")} />
      <PageGuide purpose={t("g.elig.purpose")} canDo={[t("g.elig.do1"), t("g.elig.do2")]} next={t("g.elig.next")} />
      <div className="vs-two-col" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.6fr)" }}>
        <form className="vs-card" onSubmit={submit} aria-labelledby="elig-form-title" noValidate>
          <h2 id="elig-form-title" className="vs-card-title">
            {t("elig.title")}
          </h2>
          {loadError && !schemes ? (
            <ErrorState reference={errorRequestId(loadError)} onRetry={retry} />
          ) : !schemes ? (
            <LoadingState />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--vs-sp-4)" }}>
              <div className="vs-field">
                <label htmlFor="elig-category">{t("elig.category")}</label>
                <select id="elig-category" value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="">{t("elig.notStated")}</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {categoryLabel(i18n, c)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="vs-field">
                <label htmlFor="elig-income">{t("elig.income")}</label>
                <input
                  id="elig-income"
                  inputMode="numeric"
                  autoComplete="off"
                  value={income}
                  aria-describedby="elig-income-hint"
                  onChange={(e) => setIncome(e.target.value.replace(/\D/g, "").slice(0, 9))}
                />
                <p id="elig-income-hint" className="vs-field-hint">
                  {t("elig.incomeHint")}
                </p>
              </div>
              <div className="vs-field">
                <label htmlFor="elig-level">{t("elig.level")}</label>
                <select id="elig-level" value={level} onChange={(e) => setLevel(e.target.value)}>
                  <option value="">{t("elig.notStated")}</option>
                  {levels.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="vs-btn vs-btn-primary" disabled={pending}>
                {pending ? t("common.pleaseWait") : t("elig.submit")}
              </button>
            </div>
          )}
        </form>

        <section className="vs-card vs-card-white" aria-labelledby="elig-results-title" aria-busy={pending}>
          <h2 id="elig-results-title" className="vs-card-title">
            {t("elig.resultsTitle")}
          </h2>
          {error ? (
            <ErrorState text={errorText(error, i18n)} reference={errorRequestId(error)} onRetry={() => void run()} />
          ) : !check ? (
            <p className="vs-lead" style={{ marginTop: 0 }}>
              {t("elig.idle")}
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--vs-sp-3)" }}>
              <p role="status" style={{ fontWeight: 700 }}>
                {t("elig.summary", { n: check.eligible.length, total: results.length })}
              </p>
              <ul className="vs-rule-list" style={{ gap: "var(--vs-sp-3)" }}>
                {results.map((r) => (
                  <li key={r.scheme_version_id} style={{ display: "block", border: "1px solid var(--vs-border)", borderRadius: 8, padding: "var(--vs-sp-3)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "var(--vs-sp-2)", flexWrap: "wrap" }}>
                      <strong>{r.scheme_name}</strong>
                      <StatusBadge tone={TONE[r.outcome] ?? "grey"} label={outcomeLabel(r.outcome)} />
                    </div>
                    {r.failed_rules.length > 0 && (
                      <p style={{ marginTop: 6, fontSize: "var(--vs-fs-sm)" }}>
                        <strong>{t("elig.why")}: </strong>
                        {r.failed_rules.map((f) => ruleText(r, f)).join(" ")}
                      </p>
                    )}
                    {r.outcome === "INDETERMINATE" && (
                      <p style={{ marginTop: 6, fontSize: "var(--vs-fs-sm)", color: "var(--vs-muted)" }}>{t("elig.maybeText")}</p>
                    )}
                  </li>
                ))}
              </ul>
              <Notice tone="blue" title={t("elig.note")} />
              <div>
                <Link to={status === "signed-in" ? "/apply" : "/register"} className="vs-btn vs-btn-primary">
                  {status === "signed-in" ? t("elig.toApply") : t("elig.toRegister")}
                  <VsIcon name="arrowRight" size={18} />
                </Link>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
