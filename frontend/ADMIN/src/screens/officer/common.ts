import { useEffect, useState } from "react";
import * as ep from "../../api/endpoints";
import type { ActiveScheme, Institution, WorklistSummary } from "../../api/responses";
import type { MessageKey } from "../../i18n";
import type { StatusTone } from "../../shared";

/** Every workflow stage, in pipeline order. */
export const STAGES = ["SUBMITTED", "INO_VERIFIED", "DNO_VERIFIED", "SNO_VERIFIED", "MINISTRY_APPROVED", "DISBURSED", "DEFECTIVE", "REJECTED", "WITHDRAWN"] as const;
export type StageCode = (typeof STAGES)[number];

/** A stage badge: tone plus a plain label (colour never alone). */
export const STAGE_TONE: Record<StageCode, StatusTone> = {
  SUBMITTED: "blue",
  INO_VERIFIED: "amber",
  DNO_VERIFIED: "amber",
  SNO_VERIFIED: "amber",
  MINISTRY_APPROVED: "green",
  DISBURSED: "green",
  DEFECTIVE: "red",
  REJECTED: "red",
  WITHDRAWN: "grey",
};
export const stageTone = (stage: string): StatusTone => STAGE_TONE[stage as StageCode] ?? "grey";

/** Plain label for a pipeline card / filter option. */
export const STAGE_CARD: Record<StageCode, MessageKey> = {
  SUBMITTED: "o.stage.SUBMITTED",
  INO_VERIFIED: "o.stage.INO_VERIFIED",
  DNO_VERIFIED: "o.stage.DNO_VERIFIED",
  SNO_VERIFIED: "o.stage.SNO_VERIFIED",
  MINISTRY_APPROVED: "o.stage.MINISTRY_APPROVED",
  DISBURSED: "o.stage.DISBURSED",
  DEFECTIVE: "o.stage.DEFECTIVE",
  REJECTED: "o.stage.REJECTED",
  WITHDRAWN: "o.stage.WITHDRAWN",
};

/** Stages after the institute has verified (the institute officer's "Verified" card). */
export const AFTER_INSTITUTE = ["DNO_VERIFIED", "SNO_VERIFIED", "MINISTRY_APPROVED", "DISBURSED"];

/** Loads the officer summary once per screen (counts and the stages the role acts in). */
export function useSummary() {
  const [summary, setSummary] = useState<WorklistSummary | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    ep.getWorklistSummary().then(
      (s) => live && setSummary(s),
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [tick]);
  return { summary, error, reload: () => setTick((n) => n + 1) };
}

/** Filter options: open schemes and active institutions (public lists). Failures leave the lists empty. */
export function useFilterOptions() {
  const [schemes, setSchemes] = useState<ActiveScheme[]>([]);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  useEffect(() => {
    ep.listActiveSchemes().then((r) => setSchemes(r.schemes), () => setSchemes([]));
    ep.listInstitutions().then((r) => setInstitutions(r.institutions), () => setInstitutions([]));
  }, []);
  return { schemes, institutions };
}

/** Days until a due date (negative when overdue); null without one. */
export function daysUntil(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  return Math.ceil((new Date(iso).getTime() - now) / 86_400_000);
}

/** CSV cell, guarded against spreadsheet formulas. */
export function csvCell(s: string): string {
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsv(name: string, header: string[], rows: string[][]) {
  const lines = [header.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))];
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
