import { ApiError } from "../../api/client";
import type { MaskedCount } from "../../api/responses";

/** Conflict "reason" sent by the API (details.reason), if any. */
export function conflictReason(err: unknown): string | null {
  if (err instanceof ApiError) {
    const d = err.details as { reason?: unknown } | undefined;
    if (d && typeof d === "object" && typeof d.reason === "string") return d.reason;
  }
  return null;
}

/** Runs one task per item, a few at a time, and keeps going on failure. */
export async function eachLimited<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<Array<{ item: T; ok: boolean; value?: R; error?: unknown }>> {
  const out: Array<{ item: T; ok: boolean; value?: R; error?: unknown }> = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = { item: items[i], ok: true, value: await task(items[i]) };
      } catch (error) {
        out[i] = { item: items[i], ok: false, error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** A count that the API may mask for privacy ("<5", "suppressed"). */
export function countValue(v: MaskedCount): number | null {
  return typeof v === "number" ? v : null;
}

/** Download a Blob under a file name (object URL revoked right after). */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Academic years a scheme can be worked on: last, current and next. */
export function nearbyYears(now = new Date()): string[] {
  const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const fmt = (s: number) => `${s}-${String((s + 1) % 100).padStart(2, "0")}`;
  return [fmt(y - 1), fmt(y), fmt(y + 1)];
}

/** Last resort for a code with no translation: "WRONG_STAGE" -> "Wrong stage". Never shows underscores. */
export function plainCode(code: string): string {
  const s = code.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
