// Step 3b through the api (the demo stack, any ML_MODE):
//   1. The Gumla INO of institute A (JH-GUM-01) gets 404 on institute B's (JH-GUM-03)
//      application in the same district, and B's INO the other way round; the Gumla DNO
//      and the state officer see both. Each INO's queue holds its own institution only.
//   2. An application for an institution with no active INO (JH-GUM-09, Gumla) is
//      accepted, kept at SUBMITTED, recorded (unassigned_institution_at), listed for the
//      state officer as UNASSIGNED_INSTITUTION, and seen by no INO.
// Writes one test applicant and application (step 2): run it on a disposable state.
// Reads DEMO_PASSWORD from DEMO_SEED_DIR/demo.env without printing it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SEED = process.env.DEMO_SEED_DIR ?? join(process.cwd(), '..', '.demo-seed');
const env = Object.fromEntries(
  readFileSync(join(SEED, 'demo.env'), 'utf8').split(/\r?\n/).filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const API = env.API_BASE ?? 'http://127.0.0.1:3000/api/v1';
const call = async (m, p, tok, body) => {
  const r = await fetch(API + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null;
  try { j = await r.json(); } catch { /* no body */ }
  return { s: r.status, j };
};
const login = async (email, password = env.DEMO_PASSWORD) => (await call('POST', '/auth/login', null, { email, password })).j?.access_token;
const D = 'demo@example.org';
let ok = true;
const check = (label, got, want) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  ok &&= pass;
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${label.padEnd(70)} ${JSON.stringify(got)}`);
};

const tok = {
  inoA: await login(`ino.jh-gum-01.${D}`),
  inoB: await login(`ino.jh-gum-03.${D}`),
  dno: await login(`dno.gumla.${D}`),
  sno: await login(`sno.jharkhand.${D}`),
};
const snoQueue = (await call('GET', '/applications/queue', tok.sno)).j;
const all = (await call('GET', '/applications?limit=100', tok.dno)).j;
const gumla = Array.isArray(all) ? all : all.applications ?? all.items ?? [];
const appA = gumla.find((a) => a.institution_code === 'JH-GUM-01');
const appB = gumla.find((a) => a.institution_code === 'JH-GUM-03');
console.log(`1. same district (Gumla), institute A = JH-GUM-01 (${appA?.application_no}), B = JH-GUM-03 (${appB?.application_no})`);
check('INO A opens A', (await call('GET', `/applications/${appA.id}`, tok.inoA)).s, 200);
check('INO A opens B', (await call('GET', `/applications/${appB.id}`, tok.inoA)).s, 404);
check('INO A opens B documents', (await call('GET', `/applications/${appB.id}/documents`, tok.inoA)).s, 404);
check('INO B opens B', (await call('GET', `/applications/${appB.id}`, tok.inoB)).s, 200);
check('INO B opens A', (await call('GET', `/applications/${appA.id}`, tok.inoB)).s, 404);
check('DNO Gumla opens A and B', [(await call('GET', `/applications/${appA.id}`, tok.dno)).s, (await call('GET', `/applications/${appB.id}`, tok.dno)).s], [200, 200]);
check('SNO opens A and B', [(await call('GET', `/applications/${appA.id}`, tok.sno)).s, (await call('GET', `/applications/${appB.id}`, tok.sno)).s], [200, 200]);
for (const [k, code] of [['inoA', 'JH-GUM-01'], ['inoB', 'JH-GUM-03']]) {
  const q = (await call('GET', '/applications/queue', tok[k])).j;
  const codes = [...new Set((q.applications ?? []).map((a) => a.institution_code))];
  check(`INO ${code} queue holds only ${code}`, codes.length === 0 || (codes.length === 1 && codes[0] === code), true);
}
const listA = (await call('GET', '/applications?limit=100', tok.inoA)).j;
const rowsA = Array.isArray(listA) ? listA : listA.applications ?? listA.items ?? [];
check('INO A list: every row is JH-GUM-01', rowsA.length > 0 && rowsA.every((a) => a.institution_code === 'JH-GUM-01'), true);
check('state officer: unassigned institution list empty before step 2', snoQueue.unassigned_institution?.count, 0);

console.log('2. an institution with no active INO (JH-GUM-09, Gumla)');
const run = Date.now().toString(36);
const email = `p3b-inst-${run}@example.org`;
const pw = `P3b-inst-${run}-pw1`;
check('register (Gumla)', (await call('POST', '/auth/register', null, { email, password: pw, first_name: 'Institution', last_name: 'Check', category: 'ST', domicile_state: 'Jharkhand', domicile_district: 'Gumla', caste_cert_number: 'ST-P3B-1', annual_income: '150000.00', bank_account: 'SBIN0005555:30011112222' })).s, 201);
const at = await login(email, pw);
for (const purpose of ['application_processing', 'government_verification', 'notifications']) await call('POST', '/applicants/me/consents', at, { purpose, status: 'GIVEN', notice_version: '2026-10-v1', language: 'en' });
const schemes = (await call('GET', '/schemes', null)).j;
const vid = (Array.isArray(schemes) ? schemes : schemes.items ?? schemes.schemes ?? []).find((s) => s.scheme_code === 'POST_MATRIC').scheme_version_id;
const app = await call('POST', '/applications', at, { scheme_version_id: vid, academic_year: '2026-27', institution_code: 'JH-GUM-09', institution_name: 'Unprovisioned college (synthetic)', course_name: 'B.A.', course_year: 1, declared: {} });
check('apply: 201, SUBMITTED, district not unassigned, institution unassigned', [app.s, app.j?.current_stage, app.j?.unassigned_district_at ?? null, !!app.j?.unassigned_institution_at], [201, 'SUBMITTED', null, true]);
const q2 = (await call('GET', '/applications/queue', tok.sno)).j;
const listed = (q2.unassigned_institution?.applications ?? []).find((a) => a.id === app.j.id);
check('state officer: listed, reason UNASSIGNED_INSTITUTION', listed?.reason ?? null, 'UNASSIGNED_INSTITUTION');
check('state officer: not in the unassigned district list', (q2.unassigned?.applications ?? []).some((a) => a.id === app.j.id), false);
check('INO A and INO B: 404', [(await call('GET', `/applications/${app.j.id}`, tok.inoA)).s, (await call('GET', `/applications/${app.j.id}`, tok.inoB)).s], [404, 404]);
check('DNO Gumla: 200 (district-wide, unchanged)', (await call('GET', `/applications/${app.j.id}`, tok.dno)).s, 200);
console.log(`APP_ID=${app.j.id}`);
console.log(ok ? '\nStep 3b api check: as claimed.' : '\nStep 3b api check: NOT as claimed.');
process.exit(ok ? 0 : 1);
