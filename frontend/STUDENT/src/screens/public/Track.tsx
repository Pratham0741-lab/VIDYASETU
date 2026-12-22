import { useState, type FormEvent } from "react";
import { ApiError } from "../../api/client";
import { trackApplication } from "../../api/endpoints";
import type { TrackResult, TrackStepKey } from "../../api/responses";
import { useI18n, type MessageKey } from "../../i18n";
import { errorRequestId } from "../../i18n/errors";
import { ErrorState, LoadingState, Notice, PageHeading, ProgressTimeline, useSubmitOnce, PageGuide } from "../../shared";

const STEP_LABEL: Record<TrackStepKey, MessageKey> = {
  SUBMITTED: "stage.submitted",
  INSTITUTE: "stage.institute",
  DISTRICT: "stage.district",
  STATE: "stage.state",
  MINISTRY: "stage.ministry",
  SELECTED: "stage.selected",
  SANCTIONED: "stage.sanctioned",
  PAID: "stage.paid",
};
const STAGES = Object.values(STEP_LABEL);
const NUMBER = /^VS-\d{4}-\d{2}-[0-9A-F]{10}$/i;

type View =
  | { kind: "idle" }
  | { kind: "invalid" }
  | { kind: "notFound"; number: string }
  | { kind: "error"; error: unknown }
  | { kind: "found"; result: TrackResult };

/**
 * Track an application by number, without signing in (GET /track/:no). The
 * public lookup returns only the progress steps and their dates: never the
 * applicant, institution or place.
 */
export default function TrackScreen() {
  const { t, formatDate } = useI18n();
  const [number, setNumber] = useState("");
  const [view, setView] = useState<View>({ kind: "idle" });
  const { run, pending } = useSubmitOnce(async (no: string) => {
    try {
      setView({ kind: "found", result: await trackApplication(no) });
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setView({ kind: "notFound", number: no });
      else setView({ kind: "error", error: e });
    }
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const no = number.trim().toUpperCase();
    if (!NUMBER.test(no)) {
      setView({ kind: "invalid" });
      document.getElementById("track-no")?.focus();
      return;
    }
    void run(no);
  };
  const invalid = view.kind === "invalid";
  return (
    <div className="vs-container">
      <PageHeading title={t("track.title")} lead={t("track.lead")} />
      <PageGuide purpose={t("g.track.purpose")} canDo={[t("g.track.do1"), t("g.track.do2")]} next={t("g.track.next")} />
      <form className="vs-card" onSubmit={submit} noValidate style={{ maxWidth: 720 }}>
        <div className="vs-field">
          <label htmlFor="track-no">{t("track.number")}</label>
          <div style={{ display: "flex", gap: "var(--vs-sp-2)", flexWrap: "wrap" }}>
            <input
              id="track-no"
              value={number}
              autoComplete="off"
              spellCheck={false}
              style={{ flex: "1 1 240px", textTransform: "uppercase" }}
              aria-invalid={invalid}
              aria-describedby="track-hint"
              onChange={(e) => {
                setNumber(e.target.value);
                if (invalid) setView({ kind: "idle" });
              }}
            />
            <button type="submit" className="vs-btn vs-btn-primary" disabled={pending} aria-busy={pending}>
              {t("track.submit")}
            </button>
          </div>
          <p id="track-hint" className={invalid ? "vs-field-error" : "vs-field-hint"} role={invalid ? "alert" : undefined}>
            {invalid ? t("track.invalid") : t("track.numberHint")}
          </p>
        </div>
        <p className="vs-field-hint" style={{ marginTop: "var(--vs-sp-2)" }}>
          {t("track.privacy")}
        </p>
      </form>

      <div aria-live="polite" style={{ marginTop: "var(--vs-sp-4)" }}>
        {pending && <LoadingState />}
        {!pending && view.kind === "notFound" && (
          <div style={{ maxWidth: 720 }}>
            <Notice tone="amber" title={t("track.notFoundTitle")}>
              {t("track.notFoundText", { number: view.number })}
            </Notice>
          </div>
        )}
        {!pending && view.kind === "error" && (
          <ErrorState reference={errorRequestId(view.error)} onRetry={() => void run(number.trim().toUpperCase())} />
        )}
        {!pending && view.kind === "found" && <TrackFound result={view.result} formatDate={formatDate} />}
      </div>

      {view.kind !== "found" && (
        <section className="vs-section" aria-labelledby="track-stages">
          <h2 id="track-stages" className="vs-section-title">
            {t("track.stagesTitle")}
          </h2>
          <div className="vs-card vs-card-white">
            <ProgressTimeline steps={STAGES.map((k) => ({ key: k, label: t(k), state: "pending" as const }))} label={t("track.stagesTitle")} />
          </div>
        </section>
      )}
    </div>
  );
}

function TrackFound({ result, formatDate }: { result: TrackResult; formatDate: (iso: string | null | undefined) => string }) {
  const { t } = useI18n();
  const returned = result.steps.find((s) => s.state === "returned");
  const rejected = result.steps.find((s) => s.state === "rejected");
  const withdrawn = result.steps.find((s) => s.state === "withdrawn");
  return (
    <section className="vs-section" aria-labelledby="track-result" style={{ marginTop: 0 }}>
      <h2 id="track-result" className="vs-section-title">
        {t("track.resultTitle", { number: result.application_no })}
      </h2>
      <dl className="vs-kv vs-card" style={{ marginBottom: "var(--vs-sp-4)" }}>
        <dt>{t("track.scheme")}</dt>
        <dd>{result.scheme_name}</dd>
        <dt>{t("track.year")}</dt>
        <dd>{result.academic_year}</dd>
      </dl>
      {returned && (
        <div style={{ marginBottom: "var(--vs-sp-4)" }}>
          <Notice tone="amber" title={t("track.returnedTitle")}>
            {t("track.returnedText")}
          </Notice>
        </div>
      )}
      {rejected && (
        <div style={{ marginBottom: "var(--vs-sp-4)" }}>
          <Notice tone="red" title={t("track.rejectedTitle")}>
            {t("track.rejectedText")}
          </Notice>
        </div>
      )}
      {withdrawn && (
        <div style={{ marginBottom: "var(--vs-sp-4)" }}>
          <Notice tone="grey" title={t("track.withdrawnTitle")}>
            {t("track.withdrawnText")}
          </Notice>
        </div>
      )}
      <div className="vs-card vs-card-white">
        <ProgressTimeline
          label={t("track.resultTitle", { number: result.application_no })}
          steps={result.steps.map((s) => ({
            key: s.key,
            label: t(STEP_LABEL[s.key]),
            state: s.state,
            meta: s.at ? formatDate(s.at) : undefined,
          }))}
        />
      </div>
    </section>
  );
}
