import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import * as ep from "../../api/endpoints";
import type { ActiveScheme, ApplicationDetail, ApplicationDocuments, AttentionReason, DeficiencyList, DocumentView, FraudFlags, RuleCheck } from "../../api/responses";
import type { OfficerItemDto } from "../../api/types";
import { useAuth } from "../../auth/AuthProvider";
import { can } from "../../auth/permissions";
import { useI18n, type MessageKey } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import { Accordion, WhyLine, ConfirmDialog, EmptyState, ErrorState, LoadingState, Notice, PageHeading, StatusBadge, useToast, VsIcon, type StatusTone, PageGuide } from "../../shared";
import HistoryTimeline from "../HistoryTimeline";
import ScanViewer from "../ScanViewer";
import { daysUntil, STAGE_CARD, stageTone, useSummary } from "./common";

interface Data {
  app: ApplicationDetail;
  docs: ApplicationDocuments | null;
  flags: FraudFlags | null;
  refusal: DeficiencyList["gate_refusal"];
}

type ActionKind = "verify" | "return" | "reject" | "release";
type CheckResult = "pass" | "fail" | "visual" | "review" | "skipped";

const RESULT: Record<CheckResult, { tone: StatusTone; key: MessageKey }> = {
  pass: { tone: "green", key: "o.check.pass" },
  fail: { tone: "red", key: "o.check.fail" },
  visual: { tone: "blue", key: "o.check.visual" },
  review: { tone: "amber", key: "o.check.review" },
  skipped: { tone: "grey", key: "o.check.skipped" },
};
const ruleResult = (c: RuleCheck): CheckResult =>
  c.status === "PASS" ? "pass" : c.status === "FAIL" ? "fail" : c.status === "SKIPPED" ? "skipped" : "review";

/** Problems an officer can name when returning a document (backend deficiency problem codes). */
const PROBLEMS = ["not_attested", "image_unreadable", "document_expired", "wrong_document", "name_mismatch", "dob_mismatch", "document_missing"] as const;

/**
 * One application for an officer: summary, documents with each check, fraud
 * flags, eligibility and history, and an action bar with only what this role
 * may do at this stage. Every action confirms, cannot be sent twice, and
 * shows the reference of the recorded step.
 */
export default function ApplicationView() {
  const { id = "" } = useParams();
  const i18n = useI18n();
  const { t, tk, formatDate } = i18n;
  const { me } = useAuth();
  const { summary } = useSummary();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [schemes, setSchemes] = useState<ActiveScheme[]>([]);
  const [tick, setTick] = useState(0);
  const [done, setDone] = useState<{ title: string; ref: string | null } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const app = await ep.getApplication(id);
      const [docs, flags, returned] = await Promise.all([
        ep.listDocuments(id).catch(() => null),
        ep.getFraudFlags(id).catch(() => null),
        app.current_stage === "DEFECTIVE" ? ep.listDeficiencies(id).catch(() => null) : null,
      ]);
      setData({ app, docs, flags, refusal: returned?.gate_refusal ?? null });
    } catch (e) {
      setError(e);
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load, tick]);
  useEffect(() => {
    ep.listActiveSchemes().then((r) => setSchemes(r.schemes), () => setSchemes([]));
  }, []);

  if (error) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <div className="screen-o3">
        <PageHeading title={t("o.view.title")} />
        {notFound ? (
          <EmptyState title={t("o.view.notFound")} action={<Link to="/applications" className="vs-btn vs-btn-secondary">{t("o.apps.title")}</Link>} />
        ) : (
          <ErrorState reference={errorRequestId(error)} onRetry={() => void load()} />
        )}
      </div>
    );
  }
  if (!data) return <LoadingState />;

  const { app, docs, flags, refusal } = data;
  const scheme = schemes.find((s) => s.scheme_version_id === app.scheme_version_id);
  const stageLabel = t(STAGE_CARD[app.current_stage as keyof typeof STAGE_CARD] ?? "o.stage.unknown");
  const actsHere = can(me?.role, "scrutiny.act") && !!summary?.actionable_stages.includes(app.current_stage);
  const verifiable = actsHere && app.current_stage !== "MINISTRY_APPROVED";
  const held = !!flags?.held;
  const due = daysUntil(app.stage_due_at);

  const changed = (title: string, ref: string | null) => {
    setDone({ title, ref });
    setTick((n) => n + 1);
  };

  return (
    <div className="screen-o3 o3-view">
      <PageHeading
        eyebrow={app.application_no}
        title={scheme?.scheme_name ?? t("o.view.title")}
        lead={t("o.view.lead", { year: app.academic_year })}
        actions={<StatusBadge tone={stageTone(app.current_stage)} label={stageLabel} />}
      />
      <WhyLine>{tk(`o.stageWhy.${app.current_stage}`, "")}</WhyLine>
      <PageGuide purpose={t("g.view.purpose")} canDo={[t("g.view.do1"), t("g.view.do2"), t("g.view.do3")]} next={t("g.view.next")} />
      <p>
        <Link to="/applications" className="o3-back">
          <VsIcon name="arrowRight" size={16} className="o3-flip" />
          {t("o.view.back")}
        </Link>
      </p>

      {done && (
        <div role="status">
          <Notice tone="green" title={done.title}>
            {done.ref && <p>{t("o.view.reference", { ref: done.ref })}</p>}
          </Notice>
        </div>
      )}
      {held && (
        <Notice tone="red" title={t("o.view.heldTitle")}>
          {t("o.view.heldText")}
        </Notice>
      )}
      {refusal && (
        <Notice tone="amber" title={t("o.gate.title")}>
          <p>{t("o.gate.text")}</p>
          <ul>
            {refusal.rules.map((r) => (
              <li key={r.rule_id}>{refusedRuleText(i18n, r)}</li>
            ))}
          </ul>
        </Notice>
      )}
      {app.needs_eligibility_review && (
        <Notice tone="amber" title={t("o.view.eligTitle")}>
          {t("o.view.eligText")}
        </Notice>
      )}

      {docs && <WhatToLookAt docs={docs} stage={app.current_stage} />}

      <Accordion
        headingLevel={2}
        defaultOpen="summary"
        items={[
          {
            id: "summary",
            title: t("o.acc.summary"),
            content: (
              <dl className="vs-kv">
                <dt>{t("o.col.number")}</dt>
                <dd>{app.application_no}</dd>
                <dt>{t("o.col.scheme")}</dt>
                <dd>{scheme?.scheme_name ?? t("o.none")}</dd>
                <dt>{t("o.col.year")}</dt>
                <dd>{app.academic_year}</dd>
                <dt>{t("o.col.institution")}</dt>
                <dd>{[app.institution_name, app.institution_code].filter(Boolean).join(" · ") || t("o.none")}</dd>
                <dt>{t("o.view.course")}</dt>
                <dd>{[app.course_name, app.course_year ? t("o.view.courseYear", { n: app.course_year }) : null].filter(Boolean).join(", ") || t("o.none")}</dd>
                <dt>{t("o.col.district")}</dt>
                <dd>{[app.jurisdiction_district, app.jurisdiction_state].filter(Boolean).join(", ") || t("o.none")}</dd>
                <dt>{t("o.col.submitted")}</dt>
                <dd>{formatDate(app.submitted_at, true) || t("o.none")}</dd>
                <dt>{t("o.col.stage")}</dt>
                <dd>{t("o.view.since", { stage: stageLabel, date: formatDate(app.stage_entered_at, true) })}</dd>
                <dt>{t("o.col.due")}</dt>
                <dd>
                  {app.stage_due_at ? formatDate(app.stage_due_at) : t("o.none")}
                  {due !== null && due < 0 && <> · <span className="o3-overdue">{t("dash.overdue", { n: -due })}</span></>}
                </dd>
                <dt>{t("o.view.aadhaar")}</dt>
                <dd>{app.aadhaar_authentication ? i18n.tk(`o.aadhaar.${app.aadhaar_authentication.status}`, t("o.aadhaar.other")) : t("o.none")}</dd>
              </dl>
            ),
          },
          {
            id: "documents",
            title: t("o.acc.documents"),
            aside: docs ? <StatusBadge tone="grey" label={t("o.view.docCount", { n: docs.slots.filter((s) => s.document_id).length, m: docs.checklist.length })} /> : undefined,
            content: docs ? <Documents docs={docs} /> : <Notice tone="amber" title={t("o.view.docsUnavailable")} />,
          },
          {
            id: "flags",
            title: t("o.acc.flags"),
            aside: flags ? (
              <StatusBadge tone={held ? "red" : flags.flags.some((f) => f.status !== "FALSE_POSITIVE") ? "amber" : "green"} label={held ? t("o.flags.held") : t("o.flags.n", { n: flags.flags.filter((f) => f.status !== "FALSE_POSITIVE").length })} />
            ) : undefined,
            content: flags ? <Flags flags={flags} /> : <Notice tone="amber" title={t("o.view.flagsUnavailable")} />,
          },
          {
            id: "eligibility",
            title: t("o.acc.eligibility"),
            content: <Eligibility app={app} docs={docs} />,
          },
          {
            id: "history",
            title: t("o.acc.history"),
            content: <HistoryTimeline applicationId={app.id} refreshKey={`${app.current_stage}|${app.stage_entered_at}`} />,
          },
        ]}
      />

      <ActionBar app={app} docs={docs} flags={flags} verifiable={verifiable} canRelease={can(me?.role, "fraud.act") && held} onDone={changed} />
    </div>
  );
}

/** Past the institute an officer has accepted the documents (backend OFFICER_ACCEPTED_STAGES). */
const ACCEPTED_STAGES = ["DNO_VERIFIED", "SNO_VERIFIED", "MINISTRY_APPROVED", "DISBURSED"];

/**
 * Every problem the automatic checks found, gathered by document. Put
 * together from the api's own reason codes, so it says neither more nor less
 * than the checks below. Nothing found: nothing shown.
 */
function WhatToLookAt({ docs, stage }: { docs: ApplicationDocuments; stage: string }) {
  const i18n = useI18n();
  const { t, tk } = i18n;
  const slotName = (s: string) => tk(`slot.${s}`, s.replace(/_/g, " "));
  const groups = docs.slots.map((s) => ({ title: slotName(s.slot), lines: (s.reasons ?? []).map((r) => lookText(i18n, r)).filter(Boolean) }));
  if (!ACCEPTED_STAGES.includes(stage)) {
    const across = (docs.cross_checks ?? [])
      .filter((c) => c.status === "FAIL")
      .map((c) => {
        const values = { a: String(c.values[0] ?? ""), b: String(c.values[1] ?? ""), docs: c.slots.map(slotName).join("; ") };
        return tk(`o.look.${c.code}`, tk(`o.cross.${c.code}.detail`, "", values), values);
      })
      .filter(Boolean);
    // Said once: a name that failed its own check is listed under its document.
    const said = new Set(docs.slots.filter((s) => s.reasons?.some((r) => r.code === "rule_failed" && r.rule === "name_match")).map((s) => s.slot));
    const names = (docs.flags.document_consistency_details?.names_to_compare ?? []).filter((s) => !said.has(s)).map(slotName);
    if (names.length > 0) across.push(t("o.consistencyCheck.compare", { docs: names.join("; ") }));
    groups.push({ title: t("o.look.across"), lines: across });
  }
  const found = groups.filter((g) => g.lines.length > 0);
  if (found.length === 0) return null;
  return (
    <Notice tone="blue" title={t("o.look.title")}>
      <ul className="o3-look">
        {found.map((g) => (
          <li key={g.title}>
            <strong>{g.title}</strong>
            <ul>
              {g.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <p className="o3-sub">{t("o.look.note")}</p>
    </Notice>
  );
}

/** One problem in words; "" for a row an officer always checks by eye, which says so itself. */
function lookText(i18n: ReturnType<typeof useI18n>, r: AttentionReason): string {
  const { t, tk } = i18n;
  switch (r.code) {
    case "rule_failed":
      return reasonText(i18n, { ...r, mandatory: true, status: "FAIL" }, "fail", true);
    case "missing_fields":
    case "low_confidence":
    case "not_on_application":
    case "profile_mismatch":
      return t(`o.look.${r.code}`, { fields: [...new Set(r.fields.map((f) => tk(`docField.${f}`, f.replace(/_/g, " "))))].join(", ") });
    case "wrong_type":
      return r.detected ? t("o.look.wrong_type", { type: tk(`docType.${r.detected}`, r.detected.replace(/_/g, " ").toLowerCase()) }) : t("o.look.type_uncertain");
    case "unreadable":
    case "not_read":
    case "type_uncertain":
      return t(`o.look.${r.code}`);
    default:
      return "";
  }
}

/** One rule the automatic check returned the application for, with the scheme's limit. */
function refusedRuleText({ t, tk }: ReturnType<typeof useI18n>, r: NonNullable<DeficiencyList["gate_refusal"]>["rules"][number]): string {
  if (!r.field || r.limit === null) return t("o.gate.unknown");
  const limit = typeof r.limit === "number" && r.field === "family_income_annual" ? `₹${r.limit.toLocaleString("en-IN")}` : Array.isArray(r.limit) ? r.limit.join(", ") : String(r.limit);
  return t(typeof r.limit === "number" ? "o.gate.upTo" : "o.gate.only", { field: tk(`o.gate.field.${r.field}`, r.field.replace(/_/g, " ")), limit });
}

// ------------------------------------------------------------ documents
function Documents({ docs }: { docs: ApplicationDocuments }) {
  const i18n = useI18n();
  const { t, tk } = i18n;
  const [viewing, setViewing] = useState<string | null>(null);
  if (docs.slots.length === 0) return <p className="muted">{t("o.view.noDocs")}</p>;
  return (
    <ul className="o3-docs">
      {docs.slots.map((s) => {
        const doc = docs.documents.find((d) => d.document_id === s.document_id) ?? null;
        // The api's badge: a document with a failed check is never "Auto-accepted".
        const state = s.state === "AUTO_ACCEPTED" && doc?.review_badge?.status === "NEEDS_REVIEW" ? "NEEDS_REVIEW" : s.state;
        return (
          <li key={s.slot} className="o3-doc">
            <div className="o3-doc-head">
              <p className="o3-doc-title">{tk(`slot.${s.slot}`, s.slot.replace(/_/g, " "))}</p>
              <StatusBadge tone={docTone(state, s.outcome)} label={s.outcome === "VISUAL_CHECK" ? t("o.check.visual") : tk(`docState.${state}`, s.state)} />
            </div>
            {doc ? (
              <>
                <p className="o3-sub">{doc.file_name}</p>
                {s.about && <AboutDocument about={s.about} />}
                <DocChecks doc={doc} visual={s.outcome === "VISUAL_CHECK"} />
                {s.retake && <p className="o3-sub">{t("o.check.retakeAsked")}</p>}
                <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" aria-expanded={viewing === doc.document_id} onClick={() => setViewing((v) => (v === doc.document_id ? null : doc.document_id))}>
                  <VsIcon name="file" size={16} />
                  {viewing === doc.document_id ? t("o.view.hideDoc") : t("o.view.viewDoc")}
                </button>
                {viewing === doc.document_id && (
                  <div className="o3-viewer">
                    <ScanViewer doc={doc} />
                  </div>
                )}
              </>
            ) : (
              <p className="muted">{t("o.view.notUploaded")}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function docTone(state: string, outcome?: string): StatusTone {
  if (outcome === "VISUAL_CHECK") return "blue";
  if (state === "MISSING") return "grey";
  if (state === "NEEDS_REVIEW") return "amber";
  if (state === "QUALITY_REJECTED" || state === "FAILED") return "red";
  return "green";
}

/** What the document is, whose name belongs on it and who issues it. */
function AboutDocument({ about }: { about: { type: string; holder: string } }) {
  const { t, tk } = useI18n();
  const what = tk(`docAbout.${about.type}.what`, "");
  if (!what) return null;
  return (
    <details className="o3-about">
      <summary>{t("docAbout.title")}</summary>
      <dl className="vs-kv">
        <dt>{t("docAbout.what")}</dt>
        <dd>{what}</dd>
        <dt>{t("docAbout.name")}</dt>
        <dd>{tk(`docAbout.holder.${about.holder}`, "")}</dd>
        <dt>{t("docAbout.issuer")}</dt>
        <dd>{tk(`docAbout.${about.type}.issuer`, "")}</dd>
      </dl>
    </details>
  );
}

/** Each automatic check: Pass / Fail / Visual check / Needs review, with the reason in words. */
function DocChecks({ doc, visual }: { doc: DocumentView; visual: boolean }) {
  const i18n = useI18n();
  const { t, tk } = i18n;
  const checks = doc.verification?.checks ?? [];
  const reasons = doc.review_badge?.reasons ?? [];
  const quality = doc.quality?.issues ?? [];
  if (checks.length === 0 && !visual && quality.length === 0) return <p className="o3-sub">{t("o.check.none")}</p>;
  return (
    <table className="vs-table o3-checks">
      <caption className="vs-sr-only">{t("o.check.caption", { doc: doc.file_name })}</caption>
      <thead>
        <tr>
          <th scope="col">{t("o.check.item")}</th>
          <th scope="col">{t("o.check.result")}</th>
          <th scope="col">{t("o.check.reason")}</th>
        </tr>
      </thead>
      <tbody>
        {visual && (
          <tr>
            <th scope="row">{t("o.check.visualRow")}</th>
            <td>
              <StatusBadge tone={RESULT.visual.tone} label={t(RESULT.visual.key)} />
            </td>
            <td>{t("o.check.visualText")}</td>
          </tr>
        )}
        {quality.length > 0 && (
          <tr>
            <th scope="row">{t("o.check.quality")}</th>
            <td>
              <StatusBadge tone="amber" label={t("o.check.review")} />
            </td>
            <td>{quality.map((q) => (q === "cut_off_edge" && doc.quality?.cut_sides?.length ? t("quality.cut_sides", { sides: doc.quality.cut_sides.map((x) => tk(`o.side.${x}`, x)).join(", ") }) : tk(`quality.${q}`, q.replace(/_/g, " ")))).join("; ")}</td>
          </tr>
        )}
        {checks.map((c, n) => {
          const r = ruleResult(c);
          const why = reasons.find((x) => x.rule === c.rule && x.field === c.field);
          return (
            <tr key={`${c.rule}-${c.field}-${n}`}>
              <th scope="row">{tk(`o.rule.${c.rule}`, c.rule.replace(/_/g, " "))}</th>
              <td>
                <StatusBadge tone={RESULT[r].tone} label={t(RESULT[r].key)} />
              </td>
              <td>{reasonText(i18n, c, r, !!why)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function reasonText(i18n: ReturnType<typeof useI18n>, c: RuleCheck, r: CheckResult, flagged: boolean): string {
  const { t, tk } = i18n;
  const v = (x: string | number | null) => (x === null ? t("o.none") : typeof x === "number" && c.rule === "exam_before_admission" ? String(x) : typeof x === "number" ? x.toLocaleString("en-IN") : x);
  if (r === "pass") return tk(`docRulePass.${c.rule}.${c.reason}`, t("o.check.passText"));
  if (r === "skipped") return t("o.check.skippedText");
  if (c.status === "NOT_READ") return t("o.check.notRead");
  if (c.status === "UNAVAILABLE") return t("o.check.unavailable");
  const general = t(flagged ? "o.check.mismatch" : "o.check.mismatchMinor", { read: v(c.extracted), expected: v(c.expected) });
  const values = { doc: v(c.extracted), app: v(c.expected) };
  return tk(`docRuleFail.${c.rule}.${c.reason}`, tk(`docRuleFail.${c.rule}`, general, values), values);
}

// ------------------------------------------------------------ fraud flags
function Flags({ flags }: { flags: FraudFlags }) {
  const i18n = useI18n();
  const { t, tk, formatDate } = i18n;
  if (flags.flags.length === 0) return <p className="muted">{t("o.flags.empty")}</p>;
  return (
    <ul className="o3-flags">
      {flags.flags.map((f) => (
        <li key={f.id} className="o3-flag">
          <div className="o3-doc-head">
            <p className="o3-doc-title">{tk(`flag.${f.flag_type}`, f.flag_type.replace(/_/g, " "))}</p>
            <span className="o3-badges">
              <StatusBadge tone={f.severity === "HIGH" ? "red" : f.severity === "MEDIUM" ? "amber" : "grey"} label={tk(`severity.${f.severity}`, f.severity)} />
              <StatusBadge tone={f.status === "FALSE_POSITIVE" ? "green" : f.status === "CONFIRMED" ? "red" : "amber"} label={tk(`flagStatus.${f.status}`, f.status)} />
            </span>
          </div>
          <p>{f.summary}</p>
          <p className="o3-sub">{t("o.flags.raised", { date: formatDate(f.created_at, true) })}</p>
          {f.review_notes && <p className="o3-sub">{t("o.flags.notes", { notes: f.review_notes })}</p>}
          {f.related_application_ids.length > 0 && (
            <p className="o3-sub">
              {t("o.flags.linked")}{" "}
              {f.related_application_ids.map((rid, n) => (
                <span key={rid}>
                  {n > 0 && ", "}
                  <Link to={`/applications/${encodeURIComponent(rid)}`}>{t("o.flags.linkedApp", { id: rid.slice(0, 8).toUpperCase() })}</Link>
                </span>
              ))}
              <span className="o3-sub"> {t("o.flags.linkedNote")}</span>
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------ eligibility
function Eligibility({ app, docs }: { app: ApplicationDetail; docs: ApplicationDocuments | null }) {
  const i18n = useI18n();
  const { t, tk, formatDate } = i18n;
  const consistency = docs?.flags.document_consistency_status ?? null;
  const details = docs?.flags.document_consistency_details;
  const checks = details?.checks ?? {};
  // Below the minimum confidence the check could not decide: neither a pass nor a fail.
  const unsure = (k: string) => (details?.confidence?.[k] ?? 1) < (details?.min_confidence ?? 0);
  const slotName = (s: string) => tk(`slot.${s}`, s.replace(/_/g, " "));
  const compare = (details?.names_to_compare ?? []).map(slotName);
  const across = docs?.cross_checks ?? [];
  return (
    <>
      <dl className="vs-kv">
        <dt>{t("o.elig.rules")}</dt>
        <dd>
          <StatusBadge tone={app.needs_eligibility_review ? "amber" : "green"} label={app.needs_eligibility_review ? t("o.elig.needsReview") : t("o.elig.ok")} />
        </dd>
        <dt>{t("o.elig.consistency")}</dt>
        <dd>
          {consistency ? (
            <StatusBadge tone={consistency === "CONSISTENT" ? "green" : "amber"} label={tk(`o.consistency.${consistency}`, consistency)} />
          ) : (
            t("o.elig.notChecked")
          )}
        </dd>
        {docs?.flags.document_consistency_checked_at && (
          <>
            <dt>{t("o.elig.checkedAt")}</dt>
            <dd>{formatDate(docs.flags.document_consistency_checked_at, true)}</dd>
          </>
        )}
      </dl>
      {Object.keys(checks).length + across.length > 0 && (
        <ul className="o3-elig-list">
          {Object.entries(checks).map(([k, ok]) => (
            <li key={k}>
              {unsure(k) ? (
                <StatusBadge tone="amber" label={t("o.check.review")} />
              ) : (
                <StatusBadge tone={ok ? "green" : "red"} label={ok ? t("o.check.pass") : t("o.check.fail")} />
              )}{" "}
              {tk(`o.consistencyCheck.${k}`, k.replace(/_/g, " "))}
              {k === "names_match" && compare.length > 0 && <p className="o3-sub">{t("o.consistencyCheck.compare", { docs: compare.join("; ") })}</p>}
            </li>
          ))}
          {across.map((c) => (
            <li key={c.code + c.slots.join()}>
              <StatusBadge tone={c.status === "PASS" ? "green" : "red"} label={c.status === "PASS" ? t("o.check.pass") : t("o.check.fail")} /> {tk(`o.cross.${c.code}`, c.code.replace(/_/g, " "))}
              <p className="o3-sub">{tk(`o.cross.${c.code}.detail`, "", { a: String(c.values[0] ?? ""), b: String(c.values[1] ?? ""), docs: c.slots.map(slotName).join("; ") })}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ------------------------------------------------------------ actions
function ActionBar({
  app,
  docs,
  flags,
  verifiable,
  canRelease,
  onDone,
}: {
  app: ApplicationDetail;
  docs: ApplicationDocuments | null;
  flags: FraudFlags | null;
  verifiable: boolean;
  canRelease: boolean;
  onDone: (title: string, ref: string | null) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const toast = useToast();
  const [open, setOpen] = useState<ActionKind | null>(null);
  const [slots, setSlots] = useState<string[]>([]);
  const [problem, setProblem] = useState<(typeof PROBLEMS)[number]>("not_attested");

  if (!verifiable && !canRelease) {
    return (
      <div className="o3-actionbar is-info" role="region" aria-label={t("o.act.region")}>
        <p>{app.current_stage === "MINISTRY_APPROVED" ? t("o.act.ministryNote") : t("o.act.none")}</p>
      </div>
    );
  }

  const moved = (to: string) => t(STAGE_CARD[to as keyof typeof STAGE_CARD] ?? "o.stage.unknown");
  const uploaded = (docs?.slots ?? []).filter((s) => s.document_id).map((s) => s.slot);
  const holding = (flags?.flags ?? []).filter((f) => flags?.holding_flag_ids.includes(f.id));
  const elig = app.needs_eligibility_review;

  const dialogs: Record<ActionKind, { title: string; label: string; tone?: "danger"; reason: boolean; text: string }> = {
    verify: {
      title: t("o.act.verifyTitle", { number: app.application_no }),
      label: t("o.act.verify"),
      reason: elig,
      text: elig ? t("o.act.verifyEligText") : t("o.act.verifyText"),
    },
    return: { title: t("o.act.returnTitle", { number: app.application_no }), label: t("o.act.return"), reason: true, text: t("o.act.returnText") },
    reject: { title: t("o.act.rejectTitle", { number: app.application_no }), label: t("o.act.reject"), tone: "danger", reason: true, text: t("o.act.rejectText") },
    release: { title: t("o.act.releaseTitle", { number: app.application_no }), label: t("o.act.release"), reason: true, text: t("o.act.releaseText", { n: holding.length }) },
  };
  const d = open ? dialogs[open] : null;

  const confirm = async (reason?: string) => {
    const remarks = reason?.trim() || undefined;
    if (open === "verify") {
      const r = await ep.verifyApplication(app.id, { remarks, eligibility_review_confirmed: elig ? true : undefined });
      onDone(t("o.act.verified", { to: moved(r.transition.to_stage) }), r.transition.id.slice(0, 8).toUpperCase());
    } else if (open === "reject") {
      const r = await ep.rejectApplication(app.id, { remarks: remarks ?? "" });
      onDone(t("o.act.rejected"), r.transition.id.slice(0, 8).toUpperCase());
    } else if (open === "return") {
      const items: OfficerItemDto[] = slots.map((s) => ({ document_slot: s, check_code: "OFFICER", problem_code: `deficiency.problem.${problem}` }));
      const r = await ep.issueDeficiency(app.id, { reason: remarks ?? "", items: items.length ? items : undefined, include_failed_checks: true, dry_run: false });
      onDone(t("o.act.returned", { n: r.items.length, days: r.deadline_days }), (r.deficiency_id ?? r.decision_record_id ?? "").slice(0, 8).toUpperCase() || null);
    } else if (open === "release") {
      let last = "";
      for (const f of holding) last = (await ep.disposeFlag(f.id, { status: "FALSE_POSITIVE", notes: remarks ?? "" })).id;
      onDone(t("o.act.released"), last.slice(0, 8).toUpperCase() || null);
    }
    setOpen(null);
    setSlots([]);
    toast.show(t("o.act.saved"), "green");
  };

  return (
    <>
      <div className="o3-actionbar" role="region" aria-label={t("o.act.region")}>
        <p className="o3-actionbar-note">{held(flags) && verifiable ? t("o.act.heldNote") : t("o.act.note")}</p>
        <div className="o3-actionbar-buttons">
          {verifiable && (
            <>
              <button type="button" className="vs-btn vs-btn-primary" onClick={() => setOpen("verify")} disabled={held(flags)}>
                <VsIcon name="check" size={18} />
                {t("o.act.verify")}
              </button>
              <button type="button" className="vs-btn vs-btn-secondary" onClick={() => setOpen("return")}>
                <VsIcon name="undo" size={18} />
                {t("o.act.return")}
              </button>
              <button type="button" className="vs-btn vs-btn-danger" onClick={() => setOpen("reject")}>
                <VsIcon name="x" size={18} />
                {t("o.act.reject")}
              </button>
            </>
          )}
          {canRelease && (
            <button type="button" className="vs-btn vs-btn-secondary" onClick={() => setOpen("release")}>
              <VsIcon name="pause" size={18} />
              {t("o.act.release")}
            </button>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={!!d}
        title={d?.title ?? ""}
        confirmLabel={d?.label ?? ""}
        tone={d?.tone}
        reason={d?.reason ? { label: open === "verify" ? t("o.act.eligReason") : t("o.act.reason"), minLength: 10 } : undefined}
        errorText={(e) => errorText(e, i18n)}
        onCancel={() => (setOpen(null), setSlots([]))}
        onConfirm={confirm}
      >
        <p>{d?.text}</p>
        {open === "return" && uploaded.length > 0 && (
          <fieldset className="o3-return">
            <legend>{t("o.act.returnDocs")}</legend>
            {uploaded.map((s) => (
              <label key={s} className="o3-check-line">
                <input type="checkbox" checked={slots.includes(s)} onChange={(e) => setSlots((x) => (e.target.checked ? [...x, s] : x.filter((y) => y !== s)))} />
                <span>{i18n.tk(`slot.${s}`, s.replace(/_/g, " "))}</span>
              </label>
            ))}
            {slots.length > 0 && (
              <div className="vs-field">
                <label htmlFor="o3-problem">{t("o.act.problem")}</label>
                <select id="o3-problem" value={problem} onChange={(e) => setProblem(e.target.value as (typeof PROBLEMS)[number])}>
                  {PROBLEMS.map((p) => (
                    <option key={p} value={p}>
                      {t(`problem.${p}` as MessageKey)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <p className="vs-field-hint">{t("o.act.returnHint")}</p>
          </fieldset>
        )}
      </ConfirmDialog>
    </>
  );
}

const held = (flags: FraudFlags | null) => !!flags?.held;
