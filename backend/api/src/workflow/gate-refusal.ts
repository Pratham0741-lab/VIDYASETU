import type { RuleOutcome } from '../schemes/eligibility-engine';

/**
 * Why the automatic eligibility gate returned an application, rule by rule.
 * Pure; unit-tested in gate-refusal.spec.ts. The portals word the message keys.
 */
export interface RefusedRule {
  rule_id: string;
  message_key: string | null;
  /** The detail the rule reads, e.g. "family_income_annual". */
  field: string | null;
  /** The applicant's own value; only ever shown to the applicant. */
  yours: string | number | boolean | null;
  /** What the scheme allows, e.g. 250000 or ["ST", "PVTG"]. */
  limit: string | number | boolean | string[] | null;
  /** Would the details on record pass this rule today? null: not known. */
  passes_now: boolean | null;
}

export interface GateRefusal {
  returned_at: string;
  rules: RefusedRule[];
}

/** One stored rule_evaluations row (sensitive values already withheld from its trace). */
export interface StoredRule {
  rule_id: string;
  message_key: string | null;
  trace: unknown;
}

type Plain = string | number | boolean;
const isPlain = (v: unknown): v is Plain =>
  typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';

interface Side {
  path?: string;
  resolvedValue?: unknown;
}

function decisive(record: unknown): { left: Side; right: Side } | null {
  const d = (record as { decisive?: { left?: Side; right?: Side } | null } | null)?.decisive;
  return d?.left && d.right ? { left: d.left, right: d.right } : null;
}

const APPLICANT = /^applicant\.(\w+)$/;

function read(record: unknown): Pick<RefusedRule, 'field' | 'yours' | 'limit'> {
  const d = decisive(record);
  const field = APPLICANT.exec(d?.left.path ?? '')?.[1] ?? null;
  if (!d || !field) return { field: null, yours: null, limit: null };
  const yours = d.left.resolvedValue;
  const limit = d.right.resolvedValue;
  return {
    field,
    yours: isPlain(yours) ? yours : null,
    limit: isPlain(limit) ? limit : Array.isArray(limit) ? limit.map(String) : null,
  };
}

/**
 * stored: the rules that failed at the gate. today: the same rules evaluated on
 * the applicant's details now, for the applicant only; null for anyone else,
 * who sees the rule and its limit but not the applicant's value.
 */
export function refusedRules(
  stored: readonly StoredRule[],
  today: readonly RuleOutcome[] | null,
): RefusedRule[] {
  return stored.map((s) => {
    const then = read(s.trace);
    const base = { rule_id: s.rule_id, message_key: s.message_key };
    if (!today) return { ...base, ...then, yours: null, passes_now: null };
    const now = today.find((r) => r.rule_id === s.rule_id);
    if (now?.verdict === 'FAIL') return { ...base, ...read(now.record), passes_now: false };
    // An answer that is no longer available leaves the rule undecided, not passed.
    return { ...base, ...then, passes_now: now?.verdict === 'PASS' ? true : null };
  });
}
