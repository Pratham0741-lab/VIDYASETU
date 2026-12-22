// UI Stage 4 proof: GET /audit/events against the demo stack.
//   node scripts/proofs/ui4/audit-events.mjs
// Reads DEMO_PASSWORD from DEMO_SEED_DIR/demo.env (default ../.demo-build) without printing it.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dir = resolve(process.env.DEMO_SEED_DIR || join(import.meta.dirname, '../../../../.demo-build'));
const env = Object.fromEntries(
  readFileSync(join(dir, 'demo.env'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const BASE = process.env.API_URL || 'http://localhost:3000/api/v1';
const call = async (path, token) => {
  const r = await fetch(`${BASE}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const login = async (email) => {
  const r = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: env.DEMO_PASSWORD }),
  });
  return (await r.json()).access_token;
};
let ok = true;
const check = (label, got, want) => {
  const pass = typeof want === 'function' ? want(got) : JSON.stringify(got) === JSON.stringify(want);
  ok &&= pass;
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${label.padEnd(64)} ${JSON.stringify(got)}`);
};

const ALLOWED_KEYS = [
  'seq', 'created_at', 'area', 'action', 'actor_type', 'actor_role',
  'application_id', 'application_no', 'detail', 'record_hash',
];
const ENUM = /^[A-Za-z][A-Za-z0-9_]{1,39}$/;

const auditor = await login('auditor.jharkhand.demo@example.org');
const sno = await login('sno.jharkhand.demo@example.org');

console.log('Access');
check('state officer is refused', (await call('/audit/events', sno)).s, 403);
check('no token is refused', (await call('/audit/events')).s, 401);

console.log('Auditor list');
const all = await call('/audit/events?page_size=50', auditor);
check('status', all.s, 200);
check('total > 0', all.j.total, (n) => n > 0);
check('newest first', all.j.items.map((i) => i.created_at), (a) => a.every((t, k) => k === 0 || a[k - 1] >= t));
check('only allowed fields', [...new Set(all.j.items.flatMap((i) => Object.keys(i)))].sort(), (k) =>
  k.every((x) => ALLOWED_KEYS.includes(x)),
);
check('detail values are enum codes only', all.j.items.flatMap((i) => Object.values(i.detail)), (v) =>
  v.every((x) => ENUM.test(x)),
);
check('areas listed', all.j.areas.length, (n) => n > 5);

console.log('Filters');
const wt = await call('/audit/events?area=workflow_transitions&action=INSERT&page_size=5', auditor);
check('area + action', wt.j.items.map((i) => `${i.area}/${i.action}`), (a) =>
  a.length > 0 && a.every((x) => x === 'workflow_transitions/INSERT'),
);
check('stage moves carry from/to', wt.j.items[0]?.detail, (d) => d && d.to_stage);
const one = wt.j.items.find((i) => i.application_no);
const byApp = await call(`/audit/events?application_no=${one.application_no}&page_size=100`, auditor);
check('by application number', byApp.j.items.map((i) => i.application_no), (a) =>
  a.length > 1 && a.every((x) => x === one.application_no),
);
const day = all.j.items[0].created_at.slice(0, 10);
const byDay = await call(`/audit/events?from=${day}&to=${day}&page_size=5`, auditor);
check('date range', byDay.j.items.map((i) => i.created_at.slice(0, 10)), (a) => a.every((d) => d === day));
check('bad role code is rejected', (await call('/audit/events?actor_role=bad%20role', auditor)).s, 400);

console.log(ok ? 'ALL OK' : 'SOME CHECKS FAILED');
process.exit(ok ? 0 : 1);
