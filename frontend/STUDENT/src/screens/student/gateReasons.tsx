import type { GateRefusal, RefusedRule } from "../../api/responses";
import { useI18n } from "../../i18n";

/** Details an office keeps on record; the rest are answers given on the application form. */
const ON_RECORD = new Set(["family_income_annual", "category", "pvtg_group", "age", "gender", "is_disabled", "disability_percentage", "domicile_state", "domicile_district"]);

export interface GateReason {
  why: string;
  fix: string;
}

/** The rules that returned the application, in plain words: what was found, what is allowed, what to do. */
export function useGateReasons() {
  const { t, tk, formatAmount } = useI18n();
  const label = (field: string) => tk(`formField.${field}`, field.replace(/_/g, " "));
  const value = (field: string, v: string | number | boolean): string => {
    if (typeof v === "boolean") return v ? t("common.yes") : t("common.no");
    if (typeof v === "number") return field === "family_income_annual" ? formatAmount(v) : String(v);
    return tk(`category.${v}`, v);
  };
  const one = (r: RefusedRule): GateReason => {
    if (!r.field || r.limit === null) return { why: t("gate.why.unknown"), fix: t("gate.fix.office") };
    const field = r.field;
    const vars = {
      field: label(field),
      limit: Array.isArray(r.limit) ? r.limit.map((x) => value(field, x)).join(", ") : value(field, r.limit),
      yours: r.yours === null ? "" : value(field, r.yours),
    };
    if (r.passes_now) return { why: t("gate.why.passesNow", vars), fix: t("gate.fix.resubmit") };
    const upTo = typeof r.limit === "number";
    const general = r.yours === null ? t(upTo ? "gate.why.limitUpTo" : "gate.why.limitFor", vars) : t(upTo ? "gate.why.valueUpTo" : "gate.why.valueFor", vars);
    return {
      why: r.yours === null ? general : tk(`gate.why.${field}`, general, vars),
      fix: t(ON_RECORD.has(field) ? "gate.fix.record" : "gate.fix.answer", vars),
    };
  };
  return (g: GateRefusal): GateReason[] => (g.rules.length > 0 ? g.rules.map(one) : [{ why: t("gate.why.unknown"), fix: t("gate.fix.office") }]);
}

/** True when sending it again now would only bring it back. */
export const stillRefused = (g: GateRefusal): boolean => g.rules.some((r) => r.passes_now === false);

export function GateReasonList({ refusal }: { refusal: GateRefusal }) {
  const { t } = useI18n();
  const reasons = useGateReasons()(refusal);
  return (
    <ul className="s2-reasons">
      {reasons.map((r) => (
        <li key={r.why}>
          {r.why}
          <span className="s2-fix">
            <strong>{t("fix.label")}</strong> {r.fix}
          </span>
        </li>
      ))}
    </ul>
  );
}
