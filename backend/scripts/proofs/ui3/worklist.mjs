// UI Stage 3 proof: GET /officer/summary and GET /officer/applications against the demo stack.
//   node scripts/proofs/ui3/worklist.mjs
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
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${label.padEnd(74)} ${JSON.stringify(got)}`);
};

const OFFICERS = {
  INO: 'ino.jh-gum-01.demo@example.org',
  DNO: 'dno.gumla.demo@example.org',
  SNO: 'sno.jharkhand.demo@example.org',
  MIN: 'ministry.demo@example.org',
};
const tok = {};
for (const [k, email] of Object.entries(OFFICERS)) tok[k] = await login(email);

console.log('1. summary per role');
const sum = {};
for (const k of Object.keys(OFFICERS)) {
  const r = await call('/officer/summary', tok[k]);
  sum[k] = r.j;
  const total = Object.values(r.j?.by_stage ?? {}).reduce((a, b) => a + b, 0);
  check(`${k} summary 200, actionable ${r.j?.actionable} of ${total}, stages ${r.j?.actionable_stages}`, r.s, 200);
}
check('INO acts in INO_VERIFIED only', sum.INO.actionable_stages, ['INO_VERIFIED']);
check('INO sees no unassigned counts', 'unassigned_district' in sum.INO, false);
check('SNO sees unassigned counts', [typeof sum.SNO.unassigned_district, typeof sum.SNO.unassigned_institution], ['number', 'number']);
const total = (s) => Object.values(s.by_stage).reduce((a, b) => a + b, 0);
check('jurisdiction narrows down: INO <= DNO <= SNO <= MIN', [total(sum.INO), total(sum.DNO), total(sum.SNO), total(sum.MIN)], (t) => t[0] <= t[1] && t[1] <= t[2] && t[2] <= t[3]);

console.log('2. list: totals agree with the summary');
for (const k of Object.keys(OFFICERS)) {
  const all = await call('/officer/applications?page_size=1', tok[k]);
  check(`${k} list total = summary total (${total(sum[k])})`, all.j.total, total(sum[k]));
  const q = await call('/officer/applications?actionable=true&page_size=100', tok[k]);
  check(`${k} queue filter total = summary actionable (${sum[k].actionable})`, q.j.total, sum[k].actionable);
  const f = await call('/officer/applications?flagged=true&page_size=1', tok[k]);
  check(`${k} flagged total = summary flagged (${sum[k].flagged})`, f.j.total, sum[k].flagged);
  const h = await call('/officer/applications?held=true&page_size=1', tok[k]);
  check(`${k} held total = summary held (${sum[k].held})`, h.j.total, sum[k].held);
}

console.log('3. filters, paging, no personal data');
const p1 = await call('/officer/applications?page=1&page_size=5', tok.MIN);
const p2 = await call('/officer/applications?page=2&page_size=5', tok.MIN);
check('page 1 has 5 rows', p1.j.items.length, 5);
check('pages do not overlap', p1.j.items.some((a) => p2.j.items.some((b) => b.id === a.id)), false);
const item = p1.j.items[0];
check('row carries scheme code and name', [typeof item.scheme_code, typeof item.scheme_name], ['string', 'string']);
const PII = ['applicant_id', 'first_name', 'last_name', 'email', 'phone', 'bank_account', 'aadhaar', 'dob'];
check('no personal data in rows', Object.keys(item).filter((k) => PII.some((p) => k.includes(p))), []);
const byScheme = await call(`/officer/applications?scheme=${item.scheme_code}&page_size=100`, tok.MIN);
check('scheme filter returns only that scheme', byScheme.j.items.every((a) => a.scheme_code === item.scheme_code), true);
const byNo = await call(`/officer/applications?q=${item.application_no.slice(-6)}`, tok.MIN);
check('search by part of the application number finds it', byNo.j.items.some((a) => a.id === item.id), true);
const stage = await call('/officer/applications?stage=DEFECTIVE&page_size=100', tok.SNO);
check('stage filter total = summary DEFECTIVE', stage.j.total, sum.SNO.by_stage.DEFECTIVE);

const multi = await call('/officer/applications?stage=DNO_VERIFIED,SNO_VERIFIED,MINISTRY_APPROVED&page_size=1', tok.SNO);
check('several stages at once = sum of those stages', multi.j.total, sum.SNO.by_stage.DNO_VERIFIED + sum.SNO.by_stage.SNO_VERIFIED + sum.SNO.by_stage.MINISTRY_APPROVED);

console.log('4. access');
check('DNO may not filter unassigned (403)', (await call('/officer/applications?unassigned=district', tok.DNO)).s, 403);
const un = await call('/officer/applications?unassigned=district&page_size=100', tok.SNO);
check('SNO unassigned district total = summary', un.j?.total, sum.SNO.unassigned_district);
check('bad page size rejected (400)', (await call('/officer/applications?page_size=500', tok.SNO)).s, 400);
check('bad stage rejected (400)', (await call('/officer/applications?stage=NOPE', tok.SNO)).s, 400);
check('anonymous refused (401)', (await call('/officer/summary')).s, 401);

console.log(ok ? '\nALL OK' : '\nSOME CHECKS FAILED');
process.exit(ok ? 0 : 1);
