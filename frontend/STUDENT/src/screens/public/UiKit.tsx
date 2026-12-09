import { useState } from "react";
import { useI18n } from "../../i18n";
import {
  Accordion,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeading,
  ProgressTimeline,
  StatusBadge,
  Stepper,
  SuccessState,
  useSharedText,
  useToast,
} from "../../shared";

interface Row {
  id: string;
  name: string;
  district: string;
  status: "green" | "amber" | "red";
  amount: number;
}

/**
 * The shared components with sample content, for design review (not linked in
 * the navigation; every value here is labelled sample content).
 */
export default function UiKitScreen() {
  const { t, formatAmount } = useI18n();
  const { st } = useSharedText();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(1);
  const statusLabel = { green: t("kit.badgeVerified"), amber: t("kit.badgePending"), red: t("kit.badgeFlagged") };
  const rows: Row[] = ["Asha", "Birsa", "Chandan", "Dulari", "Etwa", "Fulmani", "Gopal", "Hira", "Ismail", "Jyoti", "Kiran", "Lalita"].map((n, i) => ({
    id: String(i),
    name: `${n} (${t("kit.sample")})`,
    district: ["Gumla", "Khunti", "Lohardaga"][i % 3],
    status: (["green", "amber", "red"] as const)[i % 3],
    amount: 12000 + i * 1500,
  }));
  return (
    <div className="vs-container">
      <PageHeading title={t("kit.title")} lead={t("kit.lead")} eyebrow={t("kit.sample")} />

      <section className="vs-section" aria-labelledby="kit-badges">
        <h2 id="kit-badges" className="vs-section-title">{t("kit.badges")}</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <StatusBadge tone="green" label={t("kit.badgeVerified")} />
          <StatusBadge tone="green" label={t("kit.badgePaid")} />
          <StatusBadge tone="amber" label={t("kit.badgePending")} />
          <StatusBadge tone="amber" icon="pause" label={t("kit.badgeHold")} />
          <StatusBadge tone="red" label={t("kit.badgeRejected")} />
          <StatusBadge tone="red" icon="alert" label={t("kit.badgeFlagged")} />
          <StatusBadge tone="grey" label={t("kit.badgeNotStarted")} />
        </div>
      </section>

      <section className="vs-section" aria-labelledby="kit-timeline">
        <h2 id="kit-timeline" className="vs-section-title">{t("kit.timeline")}</h2>
        <div className="vs-card vs-card-white">
          <ProgressTimeline
            steps={[
              { key: "s", label: t("stage.submitted"), state: "done", meta: "02 Oct 2026" },
              { key: "i", label: t("stage.institute"), state: "done", meta: "05 Oct 2026" },
              { key: "d", label: t("stage.district"), state: "held", note: t("kit.heldNote") },
              { key: "st", label: t("stage.state"), state: "pending" },
              { key: "m", label: t("stage.ministry"), state: "pending" },
              { key: "sel", label: t("stage.selected"), state: "pending" },
              { key: "san", label: t("stage.sanctioned"), state: "pending" },
              { key: "p", label: t("stage.paid"), state: "pending" },
            ]}
          />
        </div>
        <div className="vs-card vs-card-white" style={{ marginTop: 12 }}>
          <ProgressTimeline
            steps={[
              { key: "s", label: t("stage.submitted"), state: "done" },
              { key: "i", label: t("stage.institute"), state: "returned", note: t("nav.returned") },
              { key: "d", label: t("stage.district"), state: "pending" },
              { key: "st", label: t("stage.state"), state: "pending" },
            ]}
          />
        </div>
      </section>

      <section className="vs-section" aria-labelledby="kit-stepper">
        <h2 id="kit-stepper" className="vs-section-title">{t("kit.stepper")}</h2>
        <Stepper steps={[t("kit.step1"), t("kit.step2"), t("kit.step3"), t("kit.step4")]} current={step} onSelect={setStep} />
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button type="button" className="vs-btn vs-btn-secondary vs-btn-sm" disabled={step === 0} onClick={() => setStep(step - 1)}>
            {st("table.prev")}
          </button>
          <button type="button" className="vs-btn vs-btn-primary vs-btn-sm" disabled={step === 3} onClick={() => setStep(step + 1)}>
            {st("table.next")}
          </button>
        </div>
      </section>

      <section className="vs-section" aria-labelledby="kit-accordion">
        <h2 id="kit-accordion" className="vs-section-title">{t("kit.accordion")}</h2>
        <Accordion
          items={[
            { id: "a1", title: t("kit.acc1"), aside: <StatusBadge tone="amber" label={t("kit.badgePending")} />, content: <p>{t("kit.acc1Text")}</p> },
            { id: "a2", title: t("kit.acc2"), content: <p>{t("kit.acc2Text")}</p> },
            { id: "a3", title: t("kit.acc3"), content: <p>{t("kit.acc3Text")}</p> },
          ]}
        />
      </section>

      <section className="vs-section" aria-labelledby="kit-table">
        <h2 id="kit-table" className="vs-section-title">{t("kit.table")}</h2>
        <DataTable<Row>
          caption={t("kit.table")}
          rows={rows}
          rowKey={(r) => r.id}
          exportName="sample-table"
          pageSize={5}
          columns={[
            { key: "name", header: t("kit.colName"), sortable: true },
            { key: "district", header: t("kit.colDistrict"), sortable: true },
            { key: "status", header: t("kit.colStatus"), text: (r) => statusLabel[r.status], render: (r) => <StatusBadge tone={r.status} label={statusLabel[r.status]} /> },
            { key: "amount", header: t("kit.colAmount"), numeric: true, sortable: true, text: (r) => String(r.amount), render: (r) => formatAmount(r.amount) },
          ]}
        />
      </section>

      <section className="vs-section" aria-labelledby="kit-dialog">
        <h2 id="kit-dialog" className="vs-section-title">{t("kit.dialog")} · {t("kit.toast")}</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="vs-btn vs-btn-primary" onClick={() => setOpen(true)}>{t("kit.openDialog")}</button>
          <button type="button" className="vs-btn vs-btn-secondary" onClick={() => toast.show(t("kit.toastText"))}>{t("kit.showToast")}</button>
        </div>
        <ConfirmDialog
          open={open}
          title={t("kit.dialogTitle")}
          confirmLabel={t("kit.dialogConfirm")}
          reason={{ minLength: 10 }}
          onCancel={() => setOpen(false)}
          onConfirm={async () => {
            await new Promise((r) => setTimeout(r, 600));
            setOpen(false);
            toast.show(t("kit.toastText"));
          }}
        >
          <p>{t("kit.dialogBody")}</p>
        </ConfirmDialog>
      </section>

      <section className="vs-section" aria-labelledby="kit-states">
        <h2 id="kit-states" className="vs-section-title">{t("kit.states")}</h2>
        <div className="vs-grid">
          <LoadingState />
          <EmptyState text={t("kit.emptyText")} />
          <ErrorState reference="req-0000-sample" onRetry={() => undefined} />
          <SuccessState title={t("kit.successTitle")} text={t("kit.successText")} />
        </div>
      </section>
    </div>
  );
}
