import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useI18n, type MessageKey } from "../../i18n";
import { Notice, PageHeading, ProgressTimeline } from "../../shared";

const STAGES: MessageKey[] = [
  "stage.submitted",
  "stage.institute",
  "stage.district",
  "stage.state",
  "stage.ministry",
  "stage.selected",
  "stage.sanctioned",
  "stage.paid",
];
const NUMBER = /^VS-\d{4}-\d{2}-[0-9A-F]{10}$/i;

/**
 * Track an application by number (UI redesign, Stage 1). The API has no
 * public lookup yet, so after checking the number's format the page says so
 * and points to sign-in; it never shows invented progress. The stage list
 * below is the fixed verification chain, not data.
 */
export default function TrackScreen() {
  const { t } = useI18n();
  const [number, setNumber] = useState("");
  const [state, setState] = useState<"idle" | "invalid" | "unavailable">("idle");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setState(NUMBER.test(number.trim()) ? "unavailable" : "invalid");
  };
  return (
    <div className="vs-container">
      <PageHeading title={t("track.title")} lead={t("track.lead")} />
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
              aria-invalid={state === "invalid"}
              aria-describedby="track-hint"
              onChange={(e) => {
                setNumber(e.target.value);
                if (state === "invalid") setState("idle");
              }}
            />
            <button type="submit" className="vs-btn vs-btn-primary">
              {t("track.submit")}
            </button>
          </div>
          <p id="track-hint" className={state === "invalid" ? "vs-field-error" : "vs-field-hint"} role={state === "invalid" ? "alert" : undefined}>
            {state === "invalid" ? t("track.invalid") : t("track.numberHint")}
          </p>
        </div>
      </form>
      {state === "unavailable" && (
        <div style={{ marginTop: "var(--vs-sp-4)", maxWidth: 720 }} role="status">
          <Notice tone="amber" title={t("track.unavailableTitle")}>
            <p>{t("track.unavailableText")}</p>
            <p style={{ marginTop: 8 }}>
              <Link to="/login">{t("track.signIn")}</Link>
            </p>
          </Notice>
        </div>
      )}
      <section className="vs-section" aria-labelledby="track-stages">
        <h2 id="track-stages" className="vs-section-title">
          {t("track.stagesTitle")}
        </h2>
        <div className="vs-card vs-card-white">
          <ProgressTimeline steps={STAGES.map((k) => ({ key: k, label: t(k), state: "pending" as const }))} label={t("track.stagesTitle")} />
        </div>
      </section>
    </div>
  );
}
