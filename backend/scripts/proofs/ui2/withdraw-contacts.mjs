// UI Stage 2 through the api (the demo stack, any ML_MODE):
//   1. GET /applications/:id/contacts: the applicant's own application lists the institute,
//      then the district office, then the state office (office helpdesks, synthetic); another
//      applicant's application is 404; officers are refused (403).
//   2. POST /applications/:id/withdraw: no / short reason is REASON_REQUIRED; an officer is
//      refused; with a reason the application is WITHDRAWN (status WITHDRAWN); a second
//      withdrawal is a conflict; history shows "withdraw"; the public track shows it; the
//      reason is stored with the transition; an upload is refused (application closed).
//   3. The database refuses a withdrawal transition row without a reason (CHECK).
// Writes one test applicant and one application: run it on a disposable state.
// Reads DEMO_PASSWORD from DEMO_SEED_DIR/demo.env without printing it.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
function psql(sql, allowFail = false) {
  const r = spawnSync('docker', ['compose', 'exec', '-T', 'postgres', 'sh', '-c', 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -q -v ON_ERROR_STOP=1'], { cwd: REPO, input: sql });
  if (r.status !== 0 && !allowFail) throw new Error(`psql failed: ${r.stderr.toString()}`);
  return { ok: r.status === 0, out: r.stdout.toString().trim(), err: r.stderr.toString() };
}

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
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${label.padEnd(72)} ${JSON.stringify(got)}`);
};

const run = Date.now().toString(36);
const email = `ui2-withdraw-${run}@example.org`;
const pw = `Ui2-withdraw-${run}-pw1`;
console.log('0. a fresh synthetic applicant (Gumla) with one application at JH-GUM-01');
check('register', (await call('POST', '/auth/register', null, { email, password: pw, first_name: 'Withdraw', last_name: 'Check', category: 'ST', domicile_state: 'Jharkhand', domicile_district: 'Gumla', caste_cert_number: 'ST-UI2-1', annual_income: '150000.00', bank_account: 'SBIN0005555:30011113333' })).s, 201);
const at = await login(email, pw);
for (const purpose of ['application_processing', 'government_verification', 'notifications']) await call('POST', '/applicants/me/consents', at, { purpose, status: 'GIVEN', notice_version: '2026-10-v1', language: 'en' });
const schemes = (await call('GET', '/schemes', null)).j;
const vid = (Array.isArray(schemes) ? schemes : schemes.items ?? schemes.schemes ?? []).find((s) => s.scheme_code === 'POST_MATRIC').scheme_version_id;
const created = await call('POST', '/applications', at, { scheme_version_id: vid, academic_year: '2026-27', institution_code: 'JH-GUM-01', institution_name: 'Koel Valley Degree College, Gumla (synthetic)', course_name: 'B.Sc. Botany', course_year: 1, declared: {} });
check('application created', created.s, 201);
const app = created.j;
console.log(`   ${app.application_no} at ${app.current_stage}`);

const ino = await login(`ino.jh-gum-01.${D}`);
const other = await login(`a01.kusum.beck.${D}`);
const otherApps = (await call('GET', '/applications', other)).j;

console.log('1. GET /applications/:id/contacts');
const contacts = await call('GET', `/applications/${app.id}/contacts`, at);
check('own application: 200', contacts.s, 200);
check('offices in order', contacts.j?.offices?.map((o) => o.level), ['INSTITUTE', 'DISTRICT', 'STATE']);
check('every contact is a synthetic office helpdesk (example.org)', contacts.j?.offices?.every((o) => /@example\.org$/.test(o.helpdesk_email ?? '') && /\+91 00000 \d{5}/.test(o.helpdesk_phone ?? '')), true);
check('no officer name or account in the payload', /officer_id|account|first_name|last_name/.test(JSON.stringify(contacts.j)), false);
check("another applicant's application: 404", (await call('GET', `/applications/${otherApps[0].id}/contacts`, at)).s, 404);
check('an officer: 403', (await call('GET', `/applications/${app.id}/contacts`, ino)).s, 403);

console.log('2. POST /applications/:id/withdraw');
const before = (await call('GET', `/applications/${app.id}`, at)).j.current_stage;
check('no reason: 400 REASON_REQUIRED', await call('POST', `/applications/${app.id}/withdraw`, at, {}).then((r) => [r.s, r.j?.error?.code ?? r.j?.code]), [400, 'REASON_REQUIRED']);
check('short reason: 400 REASON_REQUIRED', await call('POST', `/applications/${app.id}/withdraw`, at, { reason: 'too short' }).then((r) => [r.s, r.j?.error?.code ?? r.j?.code]), [400, 'REASON_REQUIRED']);
check('an officer: 403', (await call('POST', `/applications/${app.id}/withdraw`, ino, { reason: 'Officer trying to withdraw it.' })).s, 403);
check("another applicant's application: 404", (await call('POST', `/applications/${otherApps[0].id}/withdraw`, at, { reason: 'Not my application at all.' })).s, 404);
const w = await call('POST', `/applications/${app.id}/withdraw`, at, { reason: 'I have received another scholarship for this year.' });
check('withdraw: 200', w.s, 200);
check('stage and status WITHDRAWN', [w.j?.application?.current_stage, w.j?.application?.status], ['WITHDRAWN', 'WITHDRAWN']);
check(`transition ${before} -> WITHDRAWN (withdraw)`, [w.j?.transition?.from_stage, w.j?.transition?.to_stage, w.j?.transition?.trigger_action], [before, 'WITHDRAWN', 'withdraw']);
const again = await call('POST', `/applications/${app.id}/withdraw`, at, { reason: 'Withdrawing a second time.' });
check('second withdrawal refused (final stage)', again.s >= 400 && again.s < 500, true);
const hist = (await call('GET', `/applications/${app.id}/history`, at)).j.history;
check('history ends with withdraw', hist.at(-1)?.trigger_action, 'withdraw');
check('history carries no reason', JSON.stringify(hist).includes('another scholarship'), false);
const track = (await call('GET', `/track/${app.application_no}`, null)).j;
check('public track shows withdrawn', track.steps.some((s) => s.state === 'withdrawn'), true);
check('public track carries no reason', JSON.stringify(track).includes('another scholarship'), false);
check('reason stored with the transition', psql(`SELECT metadata->>'reason' FROM workflow_transitions WHERE application_id = '${app.id}' AND to_stage = 'WITHDRAWN';`).out, 'I have received another scholarship for this year.');
const form = new FormData();
form.append('document_type', 'income_certificate');
form.append('file', new Blob([Buffer.from('%PDF-1.4\n%%EOF\n')], { type: 'application/pdf' }), 'x.pdf');
const up = await fetch(`${API}/applications/${app.id}/documents`, { method: 'POST', headers: { Authorization: `Bearer ${at}` }, body: form });
const upj = await up.json().catch(() => null);
check('upload after withdrawal refused', [up.status, upj?.error?.details?.reason ?? upj?.details?.reason ?? null], [409, 'application_closed']);

console.log('3. the database');
const bad = psql(`INSERT INTO workflow_transitions (id, application_id, from_stage, to_stage, triggered_by, trigger_action, metadata)
  VALUES (gen_random_uuid(), '${app.id}', 'WITHDRAWN', 'WITHDRAWN', 'x', 'withdraw', '{}'::jsonb);`, true);
check('a withdrawal row without a reason is refused (CHECK)', [bad.ok, /workflow_transitions_withdrawal_reason_check/.test(bad.err)], [false, true]);

console.log(ok ? 'ALL OK' : 'SOME CHECKS FAILED');
process.exit(ok ? 0 : 1);
