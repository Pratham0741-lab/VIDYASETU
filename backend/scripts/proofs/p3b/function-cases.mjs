// Step 3b: officer_sees_application(), case by case, as app_user with the actor set.
//   node scripts/proofs/p3b/function-cases.mjs     (exit 1 on any mismatch)
// Uses the demo officers (Gumla, Khunti, JH-GUM-01/03, JH-KHU-02). Read only.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
function psql(sql) {
  const r = spawnSync('docker', ['compose', 'exec', '-T', 'postgres', 'sh', '-c', 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -q -v ON_ERROR_STOP=1'], { cwd: REPO, input: sql });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr.toString()}`);
  return r.stdout.toString().trim();
}
const q = (s) => (s === null ? 'NULL' : `'${s}'`);
const D = 'demo@example.org';
const officerId = (email) => psql(`SELECT o.id FROM officers o JOIN accounts u ON u.id = o.user_id WHERE u.email = '${email}';`);
const appOf = (code) => psql(`SELECT id FROM applications WHERE institution_code = '${code}' ORDER BY application_no LIMIT 1;`);
const applicantOf = (code) => psql(`SELECT applicant_id FROM applications WHERE institution_code = '${code}' ORDER BY application_no LIMIT 1;`);

const inoGum01 = officerId(`ino.jh-gum-01.${D}`);
const [gum01App, gum03App, khu02App] = ['JH-GUM-01', 'JH-GUM-03', 'JH-KHU-02'].map(appOf);
const [gum01Applicant, gum03Applicant] = ['JH-GUM-01', 'JH-GUM-03'].map(applicantOf);

// [label, actor email (null: none), args, expected]
const C = (state, district, { app = null, applicant = null, inst = null, assigned = null } = {}) =>
  `officer_sees_application(${q(state)}, ${q(district)}, ${app ? `'${app}'::uuid` : 'NULL'}, ${applicant ? `'${applicant}'::uuid` : 'NULL'}, ${q(inst)}, ${assigned ? `'${assigned}'::uuid` : 'NULL'})`;
const cases = [
  ['national: Ministry, any state', `ministry.${D}`, C('Odisha', 'Sundargarh'), true],
  ['auditor: its provisioned scope covers Gumla', `auditor.jharkhand.${D}`, C('Jharkhand', 'Gumla'), false], // expected value read below
  ['state: SNO Jharkhand, any Jharkhand district', `sno.jharkhand.${D}`, C('Jharkhand', 'Khunti', { inst: 'JH-KHU-02' }), true],
  ['state: SNO Jharkhand, another state', `sno.jharkhand.${D}`, C('Odisha', 'Sundargarh'), false],
  ['district: DNO Gumla, institution A', `dno.gumla.${D}`, C('Jharkhand', 'Gumla', { inst: 'JH-GUM-01' }), true],
  ['district: DNO Gumla, institution B', `dno.gumla.${D}`, C('Jharkhand', 'Gumla', { inst: 'JH-GUM-03' }), true],
  ['district: DNO Gumla, no institution', `dno.gumla.${D}`, C('Jharkhand', 'Gumla'), true],
  ['district: DNO Gumla, Khunti', `dno.gumla.${D}`, C('Jharkhand', 'Khunti', { inst: 'JH-KHU-02' }), false],
  ['INO JH-GUM-01: own institution', `ino.jh-gum-01.${D}`, C('Jharkhand', 'Gumla', { inst: 'JH-GUM-01' }), true],
  ['INO JH-GUM-01: same district, institution B', `ino.jh-gum-01.${D}`, C('Jharkhand', 'Gumla', { inst: 'JH-GUM-03' }), false],
  ['INO JH-GUM-01: no institution recorded', `ino.jh-gum-01.${D}`, C('Jharkhand', 'Gumla'), false],
  ['INO JH-GUM-01: own code, another district', `ino.jh-gum-01.${D}`, C('Jharkhand', 'Khunti', { inst: 'JH-GUM-01' }), false],
  ['INO JH-GUM-01: by application id, own', `ino.jh-gum-01.${D}`, C('Jharkhand', 'Gumla', { app: gum01App }), true],
  ['INO JH-GUM-01: by application id, institution B', `ino.jh-gum-01.${D}`, C('Jharkhand', 'Gumla', { app: gum03App }), false],
  ['INO JH-GUM-01: by applicant, applying at own', `ino.jh-gum-01.${D}`, C('Jharkhand', 'Gumla', { applicant: gum01Applicant }), true],
  ['INO JH-GUM-01: by applicant, applying at B', `ino.jh-gum-01.${D}`, C('Jharkhand', 'Gumla', { applicant: gum03Applicant }), false],
  ['INO JH-GUM-01: assigned to it, institution B', `ino.jh-gum-01.${D}`, C('Jharkhand', 'Gumla', { inst: 'JH-GUM-03', assigned: inoGum01 }), true],
  ['INO JH-GUM-01: assigned to it, other district', `ino.jh-gum-01.${D}`, C('Jharkhand', 'Khunti', { app: khu02App, assigned: inoGum01 }), true],
  ['INO JH-KHU-02: own institution', `ino.jh-khu-02.${D}`, C('Jharkhand', 'Khunti', { inst: 'JH-KHU-02' }), true],
  ['applicant: never through this function', `a01.kusum.beck.${D}`, C('Jharkhand', 'Gumla', { inst: 'JH-GUM-01' }), false],
  ['no actor set', null, C('Jharkhand', 'Gumla', { inst: 'JH-GUM-01' }), false],
];
// The auditor's scope is whatever it was provisioned with; read it rather than assume.
const auditorState = psql(`SELECT coalesce(o.jurisdiction_state, '') FROM officers o JOIN accounts u ON u.id = o.user_id WHERE u.email = 'auditor.jharkhand.${D}';`);
cases[1][3] = auditorState === '' || auditorState === 'Jharkhand';

let ok = true;
for (const [label, email, call, want] of cases) {
  const set = email
    ? `SELECT set_config('app.actor_id', (SELECT id::text FROM accounts WHERE email = '${email}'), true) \\g /dev/null`
    : '';
  const got = psql(`SET ROLE app_user; BEGIN; SET TRANSACTION READ ONLY; ${set}\nSELECT ${call}; COMMIT;`).split('\n').pop() === 't';
  const pass = got === want;
  ok &&= pass;
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${label.padEnd(52)} ${got}`);
}
console.log(ok ? '\nofficer_sees_application: all cases as expected.' : '\nofficer_sees_application: MISMATCH.');
process.exit(ok ? 0 : 1);
