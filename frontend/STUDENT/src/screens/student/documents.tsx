import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import * as ep from "../../api/endpoints";
import type { ApplicationDocuments, AttentionReason, CrossCheck, DocumentsComplete, DocumentSlot, DocumentView, RuleCheck, SlotOutcome } from "../../api/responses";
import { useI18n, type MessageKey } from "../../i18n";
import { errorRequestId, errorText } from "../../i18n/errors";
import { ErrorState, LoadingState, Notice, StatusBadge, VsIcon, type StatusTone } from "../../shared";

const POLL_MS = 2000;
const POLL_TRIES = 30;

/** Stages in which nothing can be uploaded any more (final stages). */
export const CLOSED_STAGES: ReadonlySet<string> = new Set(["REJECTED", "DISBURSED", "WITHDRAWN"]);

/** Stages before an officer has accepted the documents. */
const CHECKING_STAGES: ReadonlySet<string> = new Set(["SUBMITTED", "INO_VERIFIED", "DEFECTIVE"]);

/** Badge per row: Verified / Under check / Visual check / Re-upload needed (always with a text label). */
export function documentBadge(outcome: SlotOutcome): { tone: StatusTone; key: MessageKey } {
  switch (outcome) {
    case "VERIFIED":
      return { tone: "green", key: "docs.badge.verified" };
    case "VISUAL_CHECK":
      return { tone: "blue", key: "docs.badge.visual" };
    case "RECEIVED_FLAGGED":
    case "RECEIVED_REVIEW":
    case "RECEIVED_MANUAL":
      return { tone: "amber", key: "docs.badge.underCheck" };
    case "NEEDS_ATTENTION":
      return { tone: "red", key: "docs.badge.reupload" };
    case "SCANNING":
      return { tone: "blue", key: "docs.badge.scanning" };
    default:
      return { tone: "grey", key: "docs.badge.missing" };
  }
}

/** Rules worth telling the applicant about when they pass. */
const SHOWN_PASSES = new Set(["income_ceiling", "income_entered", "category_match", "name_match", "marks_minimum", "marks_entered", "institution_match", "academic_year_current", "account_match", "fee_paid_for_year", "disability_match"]);

function sizeText(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Plain-language texts for a row's reasons and checks. */
function useDocTexts() {
  const { t, tk } = useI18n();
  const fields = (names: string[]) => [...new Set(names.map((f) => tk(`docField.${f}`, f.replace(/_/g, " "))))].join(", ");
  const shownValue = (rule: string, v: string | number | null): string => {
    if (v === null) return "?";
    if (typeof v === "number" && rule === "exam_before_admission") return String(v);
    if (typeof v === "number") return rule === "academic_year_current" ? `${v}-${String((v + 1) % 100).padStart(2, "0")}` : v.toLocaleString("en-IN");
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : tk(`category.${v}`, v);
  };
  const checkText = (rule: string, result: "pass" | "fail", doc: string | number | null, app: string | number | null, why?: string) => {
    const values = { doc: shownValue(rule, doc), app: shownValue(rule, app) };
    const general = tk(`doc.check.${rule}.${result}`, rule.replace(/_/g, " "), values);
    return why ? tk(`doc.check.${rule}.${result}.${why}`, general, values) : general;
  };
  /** What the applicant can do about it; "" when there is nothing to do. */
  const fixText = (r: AttentionReason): string => {
    if (r.code === "rule_failed") return tk(`doc.fix.${r.rule}.${r.reason}`, tk(`doc.fix.${r.rule}`, ""));
    if (r.code === "quality") return r.issues.map((x) => tk(`doc.retake.tip.${x}`, "")).filter(Boolean).join(" ");
    return tk(`doc.fix.${r.code}`, "");
  };
  const reasonText = (r: AttentionReason, slot: string): string => {
    switch (r.code) {
      case "quality":
        return t("apply.retake", { issues: r.issues.map((x) => tk(`quality.${x}`, x.replace(/_/g, " "))).join(", ") || t("quality.unknown") });
      case "unreadable":
        return t("apply.unreadable");
      case "not_read":
        return t("doc.reason.not_read");
      case "missing_fields":
        return t("doc.reason.missing_fields", { fields: fields(r.fields) });
      case "not_on_application":
        return t("doc.reason.not_on_application", { fields: fields(r.fields) });
      case "rule_failed":
        return checkText(r.rule, "fail", r.extracted, r.expected, r.reason);
      case "wrong_type":
        return t("doc.reason.wrong_type", { type: r.detected ? tk(`docType.${r.detected}`, r.detected) : "?", slot });
      case "type_uncertain":
        return t("doc.reason.type_uncertain");
      case "manual_check":
        return t("doc.reason.manual_check");
      case "visual_check":
        return t("doc.reason.visual_check");
      case "low_confidence":
        return t("doc.reason.low_confidence", { fields: fields(r.fields) });
      case "profile_mismatch":
        return t("doc.reason.profile_mismatch", { fields: fields(r.fields) });
    }
  };
  const matched = (checks: RuleCheck[] | undefined): string[] =>
    (checks ?? []).filter((c) => c.status === "PASS" && SHOWN_PASSES.has(c.rule)).map((c) => checkText(c.rule, "pass", c.extracted, c.expected));
  const readSoFar = (view: DocumentView | undefined): string[] => {
    const read = (view?.extraction?.fields ?? []).filter((f) => f.value !== null && f.value !== "" && typeof f.value !== "object");
    if (read.length === 0) return [];
    const values = read.map((f) => `${tk(`docField.${f.name}`, f.name.replace(/_/g, " "))}: ${typeof f.value === "number" ? f.value.toLocaleString("en-IN") : String(f.value)}`);
    return [t("doc.readSoFar", { values: values.join("; ") })];
  };
  return { reasonText, fixText, matched, readSoFar };
}

type Retake = NonNullable<DocumentSlot["retake"]>;

/** Asks for a better photo: what is wrong with this one, and how to take the next. */
function RetakePanel({ retake }: { retake: Retake }) {
  const { t, tk } = useI18n();
  const found = retake.issues.map((x) =>
    x === "cut_off_edge" && retake.cut_sides.length > 0
      ? t("doc.retake.cutSides", { sides: retake.cut_sides.map((s) => tk(`doc.side.${s}`, s)).join(", ") })
      : tk(`quality.${x}`, x.replace(/_/g, " ")),
  );
  const tips = retake.issues.length > 0 ? retake.issues.map((x) => tk(`doc.retake.tip.${x}`, "")).filter(Boolean) : [t("doc.retake.tip.general")];
  return (
    <div className="s2-retake">
      <Notice tone="amber" title={t("doc.retake.title")}>
        <p>{found.length > 0 ? t("doc.retake.why", { issues: found.join("; ") }) : t("doc.retake.whyUnknown")}</p>
        <ul>
          {tips.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <p>{t("doc.retake.optional")}</p>
      </Notice>
    </div>
  );
}

/** What the document is, whose name belongs on it and who issues it. */
function AboutDocument({ about }: { about: NonNullable<DocumentSlot["about"]> }) {
  const { t, tk } = useI18n();
  const what = tk(`docAbout.${about.type}.what`, "");
  if (!what) return null;
  return (
    <details className="s2-about">
      <summary>{t("docAbout.title")}</summary>
      <dl>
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

/** Documents that are fine one by one but do not fit together. */
function CrossCheckNotice({ checks, slotName }: { checks: CrossCheck[]; slotName: (slot: string) => string }) {
  const { t, tk } = useI18n();
  return (
    <Notice tone="amber" title={t("cross.title")}>
      <ul className="s2-cross">
        {checks.map((c) => (
          <ReasonLine
            key={c.code + c.slots.join()}
            text={tk(`cross.${c.code}`, c.code.replace(/_/g, " "), { a: String(c.values[0] ?? ""), b: String(c.values[1] ?? ""), docs: c.slots.map(slotName).join("; ") })}
            fix={tk(`cross.fix.${c.code}`, "")}
          />
        ))}
      </ul>
      <p>{t("cross.note")}</p>
    </Notice>
  );
}

/** One reason, and under it what to do about it. */
function ReasonLine({ text, fix }: { text: string; fix: string }) {
  const { t } = useI18n();
  return (
    <li>
      {text}
      {fix && (
        <span className="s2-fix">
          <strong>{t("fix.label")}</strong> {fix}
        </span>
      )}
    </li>
  );
}

/**
 * Canonical document type of a checklist row, by its wording (mirrors the
 * backend's SLOT_DOCUMENT_TYPE). A scheme-worded row and a generic row of the
 * same type are one upload for the applicant: the file goes into both.
 */
const TYPE_WORDS: Array<[string, RegExp]> = [
  ["INCOME_CERTIFICATE", /income|form-?16/i],
  ["CASTE_CERTIFICATE", /\bst\b|caste|pvtg|tribe/i],
  ["BONAFIDE", /bona ?fide/i],
  ["MARKSHEET", /mark ?sheet|marks|matric|10th|12th/i],
  ["FEE_RECEIPT", /fee/i],
  ["BANK_PASSBOOK", /passbook|bank/i],
  ["DISABILITY_CERT", /disab|divyang/i],
  ["OFFER_LETTER", /offer/i],
];
const NO_TYPE = /domicile|photograph|scorecard|net\b|progress|i20|cas statement|verification|joining|self-certification|dob_certificate/i;
function slotType(slot: string): string | null {
  if (NO_TYPE.test(slot)) return null;
  return TYPE_WORDS.find(([, re]) => re.test(slot.replace(/_/g, " ")))?.[0] ?? null;
}
const GENERIC = new Set(["income_certificate", "caste_certificate", "marksheet", "bonafide_certificate", "admission_offer_letter"]);
function twinMap(slots: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const generic of slots.filter((x) => GENERIC.has(x))) {
    const type = slotType(generic);
    const worded = slots.find((x) => !GENERIC.has(x) && !map.has(x) && type !== null && slotType(x) === type);
    if (worded) map.set(worded, generic);
  }
  return map;
}
const RANK: Record<SlotOutcome, number> = { NEEDS_ATTENTION: 6, SCANNING: 5, MISSING: 4, RECEIVED_MANUAL: 3, RECEIVED_FLAGGED: 2, VISUAL_CHECK: 1, RECEIVED_REVIEW: 1, VERIFIED: 0 };
const worst = (a: SlotOutcome, b: SlotOutcome): SlotOutcome => (RANK[a] >= RANK[b] ? a : b);

/** Documents of one application, with polling and an application waiting for its documents moved on once they are all in. */
export function useApplicationDocuments(applicationId: string) {
  const [docs, setDocs] = useState<ApplicationDocuments | null>(null);
  const [moved, setMoved] = useState<DocumentsComplete | null>(null);
  const [error, setError] = useState<unknown>(null);
  const completing = useRef(false);
  const load = useCallback(async (): Promise<ApplicationDocuments | null> => {
    setError(null);
    try {
      for (let i = 0; i < POLL_TRIES; i++) {
        const d = await ep.listDocuments(applicationId);
        setDocs(d);
        // Still scanning (e.g. the page was reloaded meanwhile): keep looking until it settles.
        const scanning = d.slots.some((s) => s.outcome === "SCANNING");
        if (!scanning && (d.current_stage !== "SUBMITTED" || d.readiness.pending_slots.length > 0)) return d;
        if (!scanning && d.current_stage === "SUBMITTED" && d.readiness.ready) {
          if (completing.current) return d;
          completing.current = true;
          try {
            const c = await ep.completeDocuments(applicationId);
            if (!c.advanced) return d;
            setMoved(c);
            const after = await ep.listDocuments(applicationId);
            setDocs(after);
            return after;
          } finally {
            completing.current = false;
          }
        }
        await new Promise((r) => setTimeout(r, POLL_MS));
      }
    } catch (e) {
      setError(e);
    }
    return null;
  }, [applicationId]);
  useEffect(() => {
    setDocs(null);
    void load();
  }, [load]);
  return { docs, moved, error, load };
}

/**
 * The checklist for one application: each document with its badge, the reason
 * when it must be uploaded again, and an upload / re-upload button where the
 * application still takes documents.
 */
export function DocumentChecklist({ applicationId, allowedSlots }: { applicationId: string; allowedSlots?: ReadonlySet<string> | null }) {
  const i18n = useI18n();
  const { t, tk } = i18n;
  const { docs, moved, error, load } = useApplicationDocuments(applicationId);
  const { reasonText, fixText, matched, readSoFar } = useDocTexts();
  const [uploading, setUploading] = useState<string | null>(null);
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});

  if (error && !docs) return <ErrorState reference={errorRequestId(error)} onRetry={() => void load()} />;
  if (!docs) return <LoadingState />;

  const closed = CLOSED_STAGES.has(docs.current_stage);
  const twins = twinMap(docs.slots.map((x) => x.slot));
  const hidden = new Set(twins.values());
  const rows = docs.slots.filter((x) => !hidden.has(x.slot));
  const slotName = (slot: string) => tk(`slot.${slot}`, slot.replace(/_/g, " "));
  // Until an officer has accepted the documents.
  const conflicts = CHECKING_STAGES.has(docs.current_stage) ? (docs.cross_checks ?? []).filter((c) => c.status === "FAIL") : [];

  const waitForSlot = async (documentId: string, slot: string) => {
    let latest: ApplicationDocuments | null = null;
    for (let i = 0; i < POLL_TRIES; i++) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      try {
        if ((await ep.getDocument(documentId)).state === "PROCESSING") continue;
        latest = await load();
        if (latest?.slots.find((s) => s.slot === slot)?.outcome !== "SCANNING") break;
      } catch {
        break;
      }
    }
    return latest;
  };
  const uploadTo = async (slot: string, file: File) => {
    setUploading(slot);
    setStatus(t("apply.statusLive", { doc: slotName(slot), status: t("doc.outcome.SCANNING") }));
    try {
      const res = await ep.uploadDocument(applicationId, slot, file);
      const after = res.status === "PROCESSING" ? await waitForSlot(res.document_id, slot) : await load();
      const view = after?.slots.find((s) => s.slot === slot) ?? null;
      if (view) setStatus([t("apply.statusLive", { doc: slotName(slot), status: t(documentBadge(view.outcome).key) }), view.retake ? t("doc.retake.title") : ""].filter(Boolean).join(" "));
      return view;
    } catch (e) {
      setFileErrors((list) => [...list, `${file.name}: ${errorText(e, i18n)}`]);
      return null;
    } finally {
      setUploading(null);
    }
  };
  const onFile = async (slot: string, file: File | undefined) => {
    const input = inputs.current[slot];
    if (input) input.value = "";
    if (!file || uploading) return;
    setFileErrors([]);
    const view = await uploadTo(slot, file);
    const twin = twins.get(slot);
    if (view && twin) await uploadTo(twin, file);
  };

  return (
    <div className="s2-docs">
      {docs.mock_notice && (
        <Notice tone="grey" title={t("docs.demoScanTitle")}>
          {t("apply.qualityMock")}
        </Notice>
      )}
      {closed && <Notice tone="grey" title={t("docs.closed")} />}
      {moved?.current_stage === "DEFECTIVE" && docs.current_stage === "DEFECTIVE" && (
        <div role="alert">
          <Notice tone="red" title={t("def.gateTitle")}>
            <p>{t("gate.afterUpload")}</p>
            <p className="s2-actions">
              <Link className="vs-btn vs-btn-primary vs-btn-sm" to={`/deficiencies?app=${encodeURIComponent(applicationId)}`}>
                {t("gate.open")}
              </Link>
            </p>
          </Notice>
        </div>
      )}
      {conflicts.length > 0 && <CrossCheckNotice checks={conflicts} slotName={slotName} />}
      {fileErrors.length > 0 && (
        <Notice tone="red" title={t("docs.uploadFailed")}>
          {fileErrors.map((m, i) => (
            <p key={i}>{m}</p>
          ))}
        </Notice>
      )}
      <p className="vs-sr-only" aria-live="polite">
        {status}
      </p>
      {rows.length === 0 ? (
        <p className="muted">{t("docs.noneRequired")}</p>
      ) : (
        <ul className="s2-doc-list">
          {rows.map(({ slot, about, document_id, outcome, reasons, checks, moved_from, optional, retake: ownRetake }) => {
            const view = docs.documents.find((d) => d.document_id === document_id);
            const twin = docs.slots.find((x) => x.slot === twins.get(slot));
            const busyHere = uploading === slot || (!!twin && uploading === twin.slot);
            const shown: SlotOutcome = busyHere ? "SCANNING" : twin ? worst(outcome, twin.outcome) : outcome;
            const allReasons = twin && twin.outcome !== "VERIFIED" ? [...reasons, ...twin.reasons] : reasons;
            const lines = new Map(allReasons.filter((r) => r.code !== "quality" || shown === "NEEDS_ATTENTION").map((r) => [reasonText(r, slotName(slot)), fixText(r)]));
            const underCheck = shown !== "VERIFIED" && shown !== "NEEDS_ATTENTION" && shown !== "MISSING" && shown !== "SCANNING";
            const notes = [
              ...(moved_from ? [t("doc.movedHere", { from: slotName(moved_from) })] : []),
              ...(shown === "VERIFIED" ? matched(checks) : underCheck ? readSoFar(view) : []),
            ];
            const badge = documentBadge(shown);
            const mayUpload = !closed && (!allowedSlots || allowedSlots.has(slot) || (!!twin && allowedSlots.has(twin.slot)));
            const retake = underCheck && mayUpload ? (ownRetake ?? twin?.retake ?? null) : null;
            const label = view ? (shown === "NEEDS_ATTENTION" ? t("docs.reupload") : retake ? t("doc.retake.button") : t("docs.replace")) : t("docs.upload");
            return (
              <li key={slot} className={`s2-doc is-${shown.toLowerCase()}`}>
                <div className="s2-doc-main">
                  <p className="s2-doc-title">
                    {slotName(slot)}
                    {optional && <span className="muted"> · {t("common.optional")}</span>}
                  </p>
                  {view && (
                    <p className="s2-doc-file">
                      <VsIcon name="file" size={16} /> {view.file_name} · {sizeText(view.file_size_bytes)}
                    </p>
                  )}
                  <StatusBadge tone={badge.tone} label={t(badge.key)} />
                  {shown === "NEEDS_ATTENTION" && lines.size > 0 && (
                    <ul className="s2-doc-reasons">
                      {[...lines].map(([text, fix]) => (
                        <ReasonLine key={text} text={text} fix={fix} />
                      ))}
                    </ul>
                  )}
                  {(notes.length > 0 || (underCheck && lines.size > 0)) && (
                    <ul className="s2-doc-notes">
                      {underCheck && [...lines].map(([text, fix]) => <ReasonLine key={text} text={text} fix={fix} />)}
                      {notes.map((n) => (
                        <li key={n}>{n}</li>
                      ))}
                    </ul>
                  )}
                  {retake && <RetakePanel retake={retake} />}
                  {about && <AboutDocument about={about} />}
                </div>
                {mayUpload && (
                  <div className="s2-doc-action">
                    <input
                      ref={(el) => {
                        inputs.current[slot] = el;
                      }}
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                      hidden
                      onChange={(e) => void onFile(slot, e.target.files?.[0])}
                    />
                    <button
                      type="button"
                      className={`vs-btn vs-btn-sm ${shown === "NEEDS_ATTENTION" || retake || !view ? "vs-btn-primary" : "vs-btn-secondary"}`}
                      disabled={!!uploading}
                      aria-busy={busyHere}
                      aria-label={`${label}: ${slotName(slot)}`}
                      onClick={() => inputs.current[slot]?.click()}
                    >
                      <VsIcon name="download" size={16} className="s2-upload-icon" />
                      {label}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > 0 && !closed && <p className="vs-field-hint">{t("apply.fileHint")}</p>}
    </div>
  );
}
