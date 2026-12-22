import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import * as ep from "../../api/endpoints";
import type { ApplicantProfile, CreatedApplication, Draft, EligibilityCheck, FormField, Institution, SchemeResult } from "../../api/responses";
import type { CreateApplicationDto } from "../../api/types";
import { useAuth } from "../../auth/AuthProvider";
import { useI18n, type MessageKey } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import { categoryLabel } from "../../i18n/labels";
import { allResults, incomeLimit, RECORDED_FIELDS, useSchemeCatalogue, type SchemeEntry } from "../../schemes";
import {
  focusPageHeading,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  PageHeading,
  StatusBadge,
  Stepper,
  SuccessState,
  useSubmitOnce,
  useToast,
  VsIcon,
  type StatusTone,
  PageGuide,
  StepGuide,
} from "../../shared";
import { DocumentChecklist } from "./documents";

type Form = {
  schemeVersionId: string;
  academic_year: string;
  state: string;
  district: string;
  institution_code: string;
  course_name: string;
  course_year: string;
  is_hosteller: "" | "yes" | "no";
  declared: Record<string, string>;
};

function currentAcademicYear(now = new Date()): string {
  const y = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}
function nextAcademicYear(year: string): string {
  const y = Number(year.slice(0, 4)) + 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}

const emptyForm = (profile: ApplicantProfile | null): Form => ({
  schemeVersionId: "",
  academic_year: currentAcademicYear(),
  state: profile?.domicile_state ?? "",
  district: profile?.domicile_district ?? "",
  institution_code: "",
  course_name: "",
  course_year: "",
  is_hosteller: "",
  declared: {},
});

function formFromDraft(d: Draft, profile: ApplicantProfile | null, institutions: Institution[]): Form {
  const declared: Record<string, string> = {};
  for (const [k, v] of Object.entries(d.declared ?? {})) declared[k] = v === null || v === undefined ? "" : String(v);
  const inst = institutions.find((i) => i.code === d.institution_code);
  return {
    schemeVersionId: d.scheme_version_id ?? "",
    academic_year: d.academic_year ?? currentAcademicYear(),
    state: inst?.state ?? profile?.domicile_state ?? "",
    district: inst?.district ?? profile?.domicile_district ?? "",
    institution_code: d.institution_code ?? "",
    course_name: d.course_name ?? "",
    course_year: d.course_year !== null && d.course_year !== undefined ? String(d.course_year) : "",
    is_hosteller: d.is_hosteller === null || d.is_hosteller === undefined ? "" : d.is_hosteller ? "yes" : "no",
    declared,
  };
}

const isNumberField = (f: FormField) => f.types.includes("number") && f.options.length === 0;
const isBooleanField = (f: FormField) => f.types.includes("boolean") && f.options.length === 0;
/** Questions a scheme asks beyond the profile and the application's own fields. */
const declarableFields = (scheme: SchemeEntry | undefined): FormField[] => (scheme?.form?.fields ?? []).filter((f) => !RECORDED_FIELDS.has(f.key));

function toDto(form: Form, scheme: SchemeEntry | undefined, institutions: Institution[]): CreateApplicationDto {
  const declared: Record<string, unknown> = {};
  for (const f of declarableFields(scheme)) {
    const raw = form.declared[f.key];
    if (raw === undefined || raw === "") continue;
    declared[f.key] = isNumberField(f) ? Number(raw) : isBooleanField(f) ? raw === "yes" : raw;
  }
  const inst = institutions.find((i) => i.code === form.institution_code);
  return {
    scheme_version_id: form.schemeVersionId,
    academic_year: form.academic_year,
    ...(inst ? { institution_code: inst.code, institution_name: inst.name } : {}),
    ...(form.course_name.trim() ? { course_name: form.course_name.trim() } : {}),
    ...(form.course_year ? { course_year: Number(form.course_year) } : {}),
    ...(form.is_hosteller ? { is_hosteller: form.is_hosteller === "yes" } : {}),
    ...(Object.keys(declared).length ? { declared } : {}),
  };
}

/** The applicant's recorded profile, as the eligibility check reads it. */
function profileApplicant(p: ApplicantProfile | null): Record<string, unknown> {
  if (!p) return {};
  const a: Record<string, unknown> = {};
  if (p.category) a.category = p.category;
  if (p.gender) a.gender = p.gender;
  if (p.domicile_state) a.domicile_state = p.domicile_state;
  if (p.domicile_district) a.domicile_district = p.domicile_district;
  if (p.is_disabled !== null) a.is_disabled = p.is_disabled;
  const income = Number(p.annual_income);
  if (p.annual_income && Number.isFinite(income)) a.family_income_annual = income;
  if (p.dob) {
    const dob = new Date(p.dob);
    const now = new Date();
    let age = now.getFullYear() - dob.getFullYear();
    if (now.getMonth() < dob.getMonth() || (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate())) age -= 1;
    if (Number.isFinite(age)) a.age = age;
  }
  return a;
}

const STEPS: MessageKey[] = ["apply2.step.personal", "apply2.step.academic", "apply2.step.bank", "apply2.step.declaration"];
/** UI Stage 4 explainability: what each step is for, and what to check before going on. */
const STEP_TEXT: MessageKey[] = ["sg.personal.text", "sg.academic.text", "sg.bank.text", "sg.declaration.text"];
const STEP_CHECKS: MessageKey[][] = [
  ["sg.personal.c1", "sg.personal.c2"],
  ["sg.academic.c1", "sg.academic.c2"],
  ["sg.bank.c1", "sg.bank.c2"],
  ["sg.declaration.c1", "sg.declaration.c2"],
];

export default function ApplyWizardScreen() {
  const i18n = useI18n();
  const { t, formatDate } = i18n;
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { profile } = useAuth();
  const { schemes, error: schemesError, retry } = useSchemeCatalogue();
  const [institutions, setInstitutions] = useState<Institution[] | null>(null);
  const [check, setCheck] = useState<EligibilityCheck | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [form, setForm] = useState<Form>(() => emptyForm(profile));
  const [phase, setPhase] = useState<"loading" | "choose" | "form" | "done">("loading");
  const stepForm = useRef<HTMLFormElement>(null);
  // Choosing a scheme, starting over and sending each show a new page at the same address.
  const lastPhase = useRef(phase);
  useEffect(() => {
    if (lastPhase.current !== "loading" && lastPhase.current !== phase) focusPageHeading();
    lastPhase.current = phase;
  }, [phase]);
  const [step, setStep] = useState(0);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [created, setCreated] = useState<CreatedApplication | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [declared, setDeclared] = useState(false);
  const [missingConsent, setMissingConsent] = useState<string[] | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);

  const scheme = schemes?.find((s) => s.versionId === form.schemeVersionId);
  const startNew = params.get("new") === "1";

  // Load the institution list, the eligibility of every scheme for this profile, and any open draft.
  useEffect(() => {
    // Sending the form changes the address (?new=1 becomes ?app=...): keep the page that asks for the documents.
    if (created && !startNew) return;
    if (startNew) setCreated(null);
    const sentBefore = params.get("app");
    if (sentBefore) {
      // The page was reloaded after sending: the documents page has the same checklist.
      void navigate(`/documents?app=${encodeURIComponent(sentBefore)}`, { replace: true });
      return;
    }
    let live = true;
    (async () => {
      try {
        const [inst, drafts] = await Promise.all([ep.listInstitutions(), ep.listDrafts()]);
        if (!live) return;
        setInstitutions(inst.institutions);
        const open = drafts.filter((d) => d.status === "DRAFT").sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
        if (open && !startNew) {
          setDraft(open);
          setForm(formFromDraft(open, profile, inst.institutions));
          setPhase("form");
        } else {
          setPhase("choose");
        }
      } catch (e) {
        if (live) setLoadError(e);
      }
    })();
    ep.checkEligibility(profileApplicant(profile)).then(
      (c) => live && setCheck(c),
      () => live && setCheck(null),
    );
    return () => {
      live = false;
    };
    // The profile is loaded before signed-in screens render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startNew]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = useSubmitOnce(async () => {
    try {
      const dto = toDto(form, scheme, institutions ?? []);
      const d = draft ? await ep.updateDraft(draft.id, dto) : await ep.createDraft(dto);
      setDraft(d);
      toast.show(t("apply2.draftSaved", { date: formatDate(d.updated_at, true) }), "green");
    } catch (e) {
      toast.show(errorText(e, i18n), "red");
    }
  });

  const submit = async () => {
    const dto = toDto(form, scheme, institutions ?? []);
    try {
      const d = draft ? await ep.updateDraft(draft.id, dto) : await ep.createDraft(dto);
      // The application waits in SUBMITTED until its documents are uploaded and scanned.
      const app = (await ep.submitDraft(d.id, true)).application;
      setDraft(null);
      setCreated(app);
      setConfirming(false);
      setPhase("done");
      setParams({ app: app.id }, { replace: true });
      window.scrollTo({ top: 0 });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.reason === "consent_required") {
        setConfirming(false);
        navigate("/consent", { state: { next: "/apply" } });
        return;
      }
      throw e;
    }
  };

  const goTo = (next: number) => {
    setStepError(null);
    if (next > 1 && step <= 1 && (!form.institution_code || !form.academic_year)) {
      setStep(1);
      setStepError(t("apply2.needInstitution"));
      // After the step is drawn: the first choice still to be made.
      window.setTimeout(() => document.getElementById(!form.state ? "st" : !form.district ? "di" : "in")?.focus());
      return;
    }
    if (next === 3) ep.getConsents().then((c) => setMissingConsent(c.missing_for_applications), () => setMissingConsent(null));
    setStep(next);
    window.scrollTo({ top: 0 });
    // The new step's form is named by its step title, so a screen reader reads it out.
    window.setTimeout(() => stepForm.current?.focus({ preventScroll: true }));
  };

  if (loadError) return <ErrorState reference={errorRequestId(loadError)} onRetry={() => window.location.reload()} />;
  if (schemesError) return <ErrorState reference={errorRequestId(schemesError)} onRetry={retry} />;
  if (phase === "loading" || !schemes || !institutions) return <LoadingState />;
  // Without its form the scheme's questions and document list are unknown: never show a partial form.
  if (phase !== "choose" && phase !== "done" && scheme && !scheme.form) return <ErrorState onRetry={() => window.location.reload()} />;

  if (phase === "done" && created) {
    const refused = created.eligibility_gate?.routed_to === "DEFECTIVE";
    return (
      <div className="screen-s2">
        <PageHeading title={t("apply2.doneTitle")} lead={t("apply2.doneLead", { number: created.application_no })} />
        <SuccessState title={t("apply2.submitted", { number: created.application_no })} text={t("apply2.uploadNow")} />
        {refused && (
          <div className="s2-gap">
            <Notice tone="red" title={t("apply.gateRefused")}>
              {t("apply2.gateRefusedText")}
            </Notice>
          </div>
        )}
        <section className="vs-section" aria-labelledby="s2-upload">
          <h2 id="s2-upload" className="vs-section-title">
            {t("apply2.uploadTitle")}
          </h2>
          <DocumentChecklist applicationId={created.id} />
        </section>
        <p className="s2-actions">
          <Link to={`/applications/${encodeURIComponent(created.id)}`} className="vs-btn vs-btn-primary">
            {t("apps.viewStatus")}
          </Link>
        </p>
      </div>
    );
  }

  if (phase === "choose") {
    return <ChooseScheme schemes={schemes} check={check} onChoose={(id) => (setForm({ ...emptyForm(profile), schemeVersionId: id }), setStep(0), setPhase("form"))} />;
  }

  // ------------------------------------------------------------------ stepper
  const states = [...new Set(institutions.map((i) => i.state))].sort();
  const districts = [...new Set(institutions.filter((i) => i.state === form.state).map((i) => i.district))].sort();
  const inDistrict = institutions.filter((i) => i.state === form.state && i.district === form.district);
  const institution = institutions.find((i) => i.code === form.institution_code);
  const checklist = scheme?.form?.documents.checklist ?? [];
  const questions = declarableFields(scheme);

  const actions = (
    <div className="s2-form-actions">
      {step > 0 && (
        <button type="button" className="vs-btn vs-btn-secondary" onClick={() => goTo(step - 1)}>
          {t("apply.back")}
        </button>
      )}
      <button type="button" className="vs-btn vs-btn-secondary" disabled={save.pending || !form.schemeVersionId} aria-busy={save.pending} onClick={() => void save.run()}>
        {t("apply.saveDraft")}
      </button>
      {step < 3 ? (
        <button type="submit" className="vs-btn vs-btn-primary">
          {t("apply2.next")}
          <VsIcon name="arrowRight" size={18} />
        </button>
      ) : (
        <button type="submit" className="vs-btn vs-btn-primary" disabled={!declared || (missingConsent?.length ?? 0) > 0}>
          {t("apply.submit")}
        </button>
      )}
    </div>
  );

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (step < 3) goTo(step + 1);
    else if (declared) setConfirming(true);
  };

  return (
    <div className="screen-s2">
      <PageHeading
        eyebrow={scheme ? t("apply2.eyebrow", { scheme: scheme.code }) : undefined}
        title={scheme?.name ?? t("apply.title")}
        lead={t("apply2.lead")}
        actions={
          <button type="button" className="vs-btn vs-btn-ghost vs-btn-sm" onClick={() => (setParams({ new: "1" }), setDraft(null), setPhase("choose"))}>
            {t("apply2.changeScheme")}
          </button>
        }
      />
      <PageGuide purpose={t("g.apply.purpose")} canDo={[t("g.apply.do1"), t("g.apply.do2"), t("g.apply.do3")]} next={t("g.apply.next")} />
      {draft && <p className="vs-field-hint s2-gap">{t("apply2.draftFrom", { date: formatDate(draft.updated_at, true) })}</p>}
      <Stepper steps={STEPS.map((k) => t(k))} current={step} onSelect={goTo} />

      <form ref={stepForm} tabIndex={-1} className="vs-card vs-card-white s2-step" onSubmit={onSubmit} noValidate aria-labelledby="s2-step-title">
        <h2 id="s2-step-title" className="vs-sr-only">
          {t(STEPS[step])}
        </h2>
        <StepGuide step={step + 1} total={STEPS.length} title={t(STEPS[step])} text={t(STEP_TEXT[step])} checks={STEP_CHECKS[step].map((k) => t(k))} />

        {step === 0 && (
          <>
            <p className="vs-field-hint">{t("apply2.personalLocked")}</p>
            <ProfileFacts profile={profile} />
            <p className="s2-gap">
              <Link to="/profile">{t("apply2.personalChange")}</Link>
            </p>
          </>
        )}

        {step === 1 && (
          <>
            {stepError && (
              <div className="s2-gap">
                <Notice tone="red" title={stepError} />
              </div>
            )}
            <div className="vs-form-grid">
              <Field id="ay" label={t("apply.academicYear")}>
                <select id="ay" value={form.academic_year} onChange={(e) => set("academic_year", e.target.value)}>
                  {[currentAcademicYear(), nextAcademicYear(currentAcademicYear())].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="st" label={t("apply2.state")}>
                <select id="st" value={form.state} aria-invalid={!!stepError && !form.state} onChange={(e) => setForm((f) => ({ ...f, state: e.target.value, district: "", institution_code: "" }))}>
                  <option value="">{t("apply2.choose")}</option>
                  {states.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="di" label={t("apply2.district")}>
                <select id="di" value={form.district} disabled={!form.state} aria-invalid={!!stepError && !form.district} onChange={(e) => setForm((f) => ({ ...f, district: e.target.value, institution_code: "" }))}>
                  <option value="">{t("apply2.choose")}</option>
                  {districts.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="in" label={t("apply2.institution")} hint={form.district && inDistrict.length === 0 ? t("apply2.noInstitutions") : undefined}>
                <select id="in" value={form.institution_code} disabled={!form.district} aria-invalid={!!stepError && !form.institution_code} onChange={(e) => set("institution_code", e.target.value)}>
                  <option value="">{t("apply2.choose")}</option>
                  {inDistrict.map((i) => (
                    <option key={i.code} value={i.code}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="cn" label={t("apply.courseName")} optional>
                <input id="cn" value={form.course_name} onChange={(e) => set("course_name", e.target.value)} />
              </Field>
              <Field id="cy" label={t("apply.courseYear")} optional>
                <input id="cy" type="number" inputMode="numeric" min={1} max={10} value={form.course_year} onChange={(e) => set("course_year", e.target.value)} />
              </Field>
              <Field id="ho" label={t("apply.hosteller")} optional>
                <select id="ho" value={form.is_hosteller} onChange={(e) => set("is_hosteller", e.target.value as Form["is_hosteller"])}>
                  <option value="">{t("common.notStated")}</option>
                  <option value="yes">{t("common.yes")}</option>
                  <option value="no">{t("common.no")}</option>
                </select>
              </Field>
            </div>
            <h3 className="s2-subtitle">{t("apply2.income")}</h3>
            <p>
              {profile?.annual_income && Number.isFinite(Number(profile.annual_income)) ? i18n.formatAmount(Number(profile.annual_income)) : t("common.notStated")}{" "}
              <span className="vs-field-hint">· {t("apply2.incomeRecorded")}</span>
            </p>
            {questions.length > 0 && (
              <>
                <h3 className="s2-subtitle">{t("apply.schemeFieldsTitle")}</h3>
                <div className="vs-form-grid">
                  {questions.map((f) => (
                    <SchemeQuestion key={f.key} field={f} value={form.declared[f.key] ?? ""} onChange={(v) => setForm((x) => ({ ...x, declared: { ...x.declared, [f.key]: v } }))} />
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <h3 className="s2-subtitle">{t("apply2.bankTitle")}</h3>
            <dl className="vs-kv">
              <dt>{t("apply2.bankAccount")}</dt>
              <dd>{profile?.bank_account_masked ?? t("common.notStated")}</dd>
            </dl>
            <p className="vs-field-hint">{t("apply2.bankNote")}</p>
            <h3 className="s2-subtitle">{t("apply2.docsTitle", { scheme: scheme?.name ?? "" })}</h3>
            {checklist.length === 0 ? (
              <p className="muted">{t("docs.noneRequired")}</p>
            ) : (
              <ol className="s2-required">
                {checklist.map((slot) => (
                  <li key={slot}>
                    <VsIcon name="file" size={18} />
                    {i18n.tk(`slot.${slot}`, slot.replace(/_/g, " "))}
                  </li>
                ))}
              </ol>
            )}
            <Notice tone="blue" title={t("apply2.docsWhenTitle")}>
              {t("apply2.docsWhenText")}
            </Notice>
          </>
        )}

        {step === 3 && (
          <>
            <Review form={form} scheme={scheme} institution={institution} profile={profile} checklist={checklist} questions={questions} onEdit={goTo} />
            {missingConsent && missingConsent.length > 0 && (
              <div className="s2-gap">
                <Notice tone="red" title={t("apply.consentMissing")}>
                  <p>{t("apply2.consentText")}</p>
                  <p className="s2-actions">
                    <Link className="vs-btn vs-btn-secondary vs-btn-sm" to="/consent" state={{ next: "/apply" }}>
                      {t("apply.toConsent")}
                    </Link>
                  </p>
                </Notice>
              </div>
            )}
            <div className="s2-declaration">
              <input id="decl" type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} />
              <label htmlFor="decl">{t("apply2.declaration")}</label>
            </div>
          </>
        )}

        {actions}
      </form>

      <ConfirmDialog
        open={confirming}
        title={t("apply2.confirmTitle")}
        confirmLabel={t("apply.submit")}
        errorText={(e) => errorText(e, i18n)}
        onCancel={() => setConfirming(false)}
        onConfirm={submit}
      >
        <p>{t("apply2.confirmText", { scheme: scheme?.name ?? "", year: form.academic_year })}</p>
      </ConfirmDialog>
    </div>
  );
}

function Field({ id, label, hint, optional, children }: { id: string; label: string; hint?: string; optional?: boolean; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="vs-field">
      <label htmlFor={id}>
        {label}
        {optional && <span className="vs-field-hint"> · {t("common.optional")}</span>}
      </label>
      {children}
      {hint && <p className="vs-field-hint">{hint}</p>}
    </div>
  );
}

function SchemeQuestion({ field, value, onChange }: { field: FormField; value: string; onChange: (v: string) => void }) {
  const { t, tk } = useI18n();
  const id = `q-${field.key}`;
  const label = tk(`formField.${field.key}`, field.key.replace(/_/g, " "));
  const hint = field.limits.length > 0 ? t("apply.limit", { values: field.limits.map((l) => String(l.value)).join(" / ") }) : undefined;
  return (
    <Field id={id} label={label} hint={hint}>
      {field.options.length > 0 ? (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t("common.notStated")}</option>
          {field.options.map((o) => (
            <option key={String(o)} value={String(o)}>
              {tk(`option.${String(o)}`, String(o))}
            </option>
          ))}
        </select>
      ) : isBooleanField(field) ? (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t("common.notStated")}</option>
          <option value="yes">{t("common.yes")}</option>
          <option value="no">{t("common.no")}</option>
        </select>
      ) : (
        <input id={id} type={isNumberField(field) ? "number" : "text"} inputMode={isNumberField(field) ? "decimal" : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

function ProfileFacts({ profile }: { profile: ApplicantProfile | null }) {
  const i18n = useI18n();
  const { t, tk, formatDate, formatAmount } = i18n;
  if (!profile) return <LoadingState />;
  const rows: Array<[string, string]> = [
    [t("apply2.fullName"), `${profile.first_name} ${profile.last_name}`.trim()],
    [t("field.category"), profile.category ? categoryLabel(i18n, profile.category) : t("common.notStated")],
    [t("field.gender"), profile.gender ? tk(`gender.${profile.gender}`, profile.gender) : t("common.notStated")],
    [t("field.dob"), profile.dob ? formatDate(profile.dob) : t("common.notStated")],
    [t("field.domicileState"), [profile.domicile_district, profile.domicile_state].filter(Boolean).join(", ") || t("common.notStated")],
    [t("field.annualIncome"), profile.annual_income && Number.isFinite(Number(profile.annual_income)) ? formatAmount(Number(profile.annual_income)) : t("common.notStated")],
  ];
  return (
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
  );
}

function Review({
  form,
  scheme,
  institution,
  profile,
  checklist,
  questions,
  onEdit,
}: {
  form: Form;
  scheme: SchemeEntry | undefined;
  institution: Institution | undefined;
  profile: ApplicantProfile | null;
  checklist: string[];
  questions: FormField[];
  onEdit: (step: number) => void;
}) {
  const { t, tk } = useI18n();
  const section = (title: string, stepIndex: number, body: ReactNode) => (
    <section className="s2-review">
      <div className="s2-review-head">
        <h3 className="s2-subtitle">{title}</h3>
        <button type="button" className="vs-btn vs-btn-ghost vs-btn-sm" onClick={() => onEdit(stepIndex)} aria-label={t("apply2.editSection", { section: title })}>
          {t("apply2.edit")}
        </button>
      </div>
      {body}
    </section>
  );
  const answered = questions.filter((f) => form.declared[f.key]);
  return (
    <div className="s2-stack">
      <p>{t("apply.reviewText")}</p>
      {section(t("apply2.step.personal"), 0, <ProfileFacts profile={profile} />)}
      {section(
        t("apply2.step.academic"),
        1,
        <dl className="vs-kv">
          <dt>{t("apply.scheme")}</dt>
          <dd>{scheme?.name ?? t("common.notStated")}</dd>
          <dt>{t("apply.academicYear")}</dt>
          <dd>{form.academic_year}</dd>
          <dt>{t("apply2.institution")}</dt>
          <dd>{institution ? `${institution.name} (${institution.district}, ${institution.state})` : t("common.notStated")}</dd>
          <dt>{t("apply.courseName")}</dt>
          <dd>{form.course_name || t("common.notStated")}</dd>
          <dt>{t("apply.courseYear")}</dt>
          <dd>{form.course_year ? t("apply.courseYearN", { n: form.course_year }) : t("common.notStated")}</dd>
          <dt>{t("apply.hosteller")}</dt>
          <dd>{form.is_hosteller ? t(form.is_hosteller === "yes" ? "common.yes" : "common.no") : t("common.notStated")}</dd>
          {answered.map((f) => (
            <div key={f.key} className="s2-kv-row">
              <dt>{tk(`formField.${f.key}`, f.key.replace(/_/g, " "))}</dt>
              <dd>{form.declared[f.key]}</dd>
            </div>
          ))}
        </dl>,
      )}
      {section(
        t("apply2.step.bank"),
        2,
        <dl className="vs-kv">
          <dt>{t("apply2.bankAccount")}</dt>
          <dd>{profile?.bank_account_masked ?? t("common.notStated")}</dd>
          <dt>{t("apply2.docsToUpload")}</dt>
          <dd>{checklist.length ? checklist.map((s) => tk(`slot.${s}`, s.replace(/_/g, " "))).join(", ") : t("docs.noneRequired")}</dd>
        </dl>,
      )}
    </div>
  );
}

const OUTCOME: Record<string, { tone: StatusTone; key: MessageKey }> = {
  ELIGIBLE: { tone: "green", key: "elig.eligible" },
  INELIGIBLE: { tone: "red", key: "elig.notEligible" },
  INDETERMINATE: { tone: "amber", key: "elig.maybe" },
};

function ChooseScheme({ schemes, check, onChoose }: { schemes: SchemeEntry[]; check: EligibilityCheck | null; onChoose: (versionId: string) => void }) {
  const { t, tk, formatAmount } = useI18n();
  const { profile } = useAuth();
  const results = new Map((check ? allResults(check) : []).map((r) => [r.scheme_version_id, r]));
  const ruleText = (r: SchemeResult, rule: { message_key: string | null; explanation: string }) => {
    const limit = incomeLimit(schemes.find((s) => s.code === r.scheme_code)?.form ?? null);
    const income = Number(profile?.annual_income);
    const vars = { scheme: r.scheme_name, income: Number.isFinite(income) ? formatAmount(income) : "", limit: limit !== null ? formatAmount(limit) : "" };
    return rule.message_key ? tk(`rule.${rule.message_key}`, rule.explanation, vars) : rule.explanation;
  };
  return (
    <div className="screen-s2">
      <PageHeading title={t("apply2.chooseTitle")} lead={t("apply2.chooseLead")} />
      <PageGuide purpose={t("g.applyChoose.purpose")} canDo={[t("g.applyChoose.do1"), t("g.applyChoose.do2")]} next={t("g.applyChoose.next")} />
      {schemes.length === 0 ? (
        <EmptyState title={t("apply2.noSchemes")} />
      ) : (
        <ul className="s2-scheme-list">
          {schemes.map((s) => {
            const r = results.get(s.versionId);
            const o = r ? (OUTCOME[r.outcome] ?? OUTCOME.INDETERMINATE) : null;
            const canApply = !r || r.outcome !== "INELIGIBLE";
            return (
              <li key={s.versionId} className="vs-scheme-card s2-scheme">
                <div className="s2-app-head">
                  <h2 className="s2-app-title">{s.name}</h2>
                  {o ? <StatusBadge tone={o.tone} label={t(o.key)} /> : <StatusBadge tone="grey" label={t("apply2.notChecked")} />}
                </div>
                {r && r.outcome === "INELIGIBLE" && (
                  <ul className="s2-reasons">
                    {r.failed_rules.map((rule) => (
                      <li key={rule.rule_id}>{ruleText(r, rule)}</li>
                    ))}
                  </ul>
                )}
                {r && r.outcome === "INDETERMINATE" && <p className="vs-field-hint">{t("apply2.maybeText")}</p>}
                <p className="s2-actions">
                  <button type="button" className={`vs-btn vs-btn-sm ${canApply ? "vs-btn-primary" : "vs-btn-secondary"}`} disabled={!canApply} onClick={() => onChoose(s.versionId)} aria-label={t("apply2.applyFor", { scheme: s.name })}>
                    {t("apply2.applyThis")}
                  </button>
                  <Link to={`/schemes/${encodeURIComponent(s.code)}`} className="vs-btn vs-btn-ghost vs-btn-sm" aria-label={t("apply2.aboutScheme", { scheme: s.name })}>
                    {t("apply2.about")}
                  </Link>
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
