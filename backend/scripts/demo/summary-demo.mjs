#!/usr/bin/env node
// VIDYASETU demo summary (read-only): the headline numbers of the demo dataset,
// checked against docs/DEMO.md, plus one demo document opened through the
// officer API (proves the MinIO objects are there, not only the rows).
//
// Exits 1 if any number differs or the document cannot be opened.
// Reads DEMO_SEED_DIR/demo.env (DEMO_PASSWORD, API_BASE) like the seed. Writes
// nothing except what the API itself logs: one login, and one
// document_access_log row for the document it opens.
//
// Usage (stack running):  node scripts/demo/summary-demo.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = resolve(process.env.DEMO_SEED_DIR ?? join(REPO, '..', '.demo-seed'));
const ENV = Object.fromEntries(
  readFileSync(join(OUT, 'demo.env'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const API = ENV.API_BASE ?? 'http://127.0.0.1:3000/api/v1';

/**
 * What docs/DEMO.md promises. A list means "one of these".
 * demo_documents: DOCS_NOW for a build made today; 644 for a backup made before the
 * checklists listed each document once (2026-12-06): those applicants uploaded one file per
 * row of the old, longer checklists, and a restore brings those files back as they were.
 */
const DOCS_NOW = 402; // measured on a fresh rebuild, 2026-12-06
const EXPECTED = {
  demo_accounts: 77, // 17 officers + 60 applicants (the SUPER_ADMIN is not counted)
  demo_applications: 60,
  demo_documents: [DOCS_NOW, 644],
  funnel_submitted: 60,
  funnel_selected: 28,
  funnel_sanctioned: 11,
  funnel_held: 4,
  orphaned_applications: 0, // waiting at INO/DNO/SNO with no active officer of that role in scope
  no_district: 0, // applications without a district reach no INO or DNO
  unassigned_district: 0, // the state officer's "Unassigned district" list (no active INO and DNO there)
  unassigned_district_sql: 0, // the same, counted in the database for every demo application
  unassigned_institution: 0, // the state officer's "Unassigned institution" list (no active INO for it)
  unassigned_institution_sql: 0, // the same, counted in the database
};

function sql(q) {
  const r = spawnSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', 'sh', '-c', 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -q'],
    { cwd: REPO, input: q },
  );
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr.toString()}`);
  return r.stdout.toString().trim();
}

async function call(method, path, token, body) {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return r;
}

const admin = (ENV.ADMIN_EMAIL ?? '').toLowerCase().replace(/'/g, "''");
const actual = {};
const [acc, apps, docs, docId] = sql(`
SELECT count(*) FROM accounts WHERE email LIKE '%.demo@example.org' AND lower(email) <> '${admin}';
SELECT count(*) FROM applications a JOIN applicants p ON p.id=a.applicant_id JOIN accounts u ON u.id=p.user_id
  WHERE u.email LIKE '%.demo@example.org' AND a.submitted_at IS NOT NULL;
SELECT count(*) FROM documents d JOIN applications a ON a.id=d.application_id JOIN applicants p ON p.id=a.applicant_id
  JOIN accounts u ON u.id=p.user_id WHERE u.email LIKE '%.demo@example.org';
SELECT d.id FROM documents d JOIN applications a ON a.id=d.application_id JOIN applicants p ON p.id=a.applicant_id
  JOIN accounts u ON u.id=p.user_id WHERE u.email LIKE '%.demo@example.org' ORDER BY d.created_at LIMIT 1;
`).split('\n');
const [orphans, noDistrict, unassignedSql, unassignedInstitutionSql] = sql(`
SELECT count(*) FROM applications a
 WHERE a.current_stage IN ('INO_VERIFIED', 'DNO_VERIFIED', 'SNO_VERIFIED')
   AND NOT EXISTS (
     SELECT 1 FROM officers o JOIN roles r ON r.id = o.role_id JOIN accounts u ON u.id = o.user_id
      WHERE u.is_active
        AND r.name = CASE a.current_stage WHEN 'INO_VERIFIED' THEN 'INSTITUTE_NODAL_OFFICER'
                                          WHEN 'DNO_VERIFIED' THEN 'DISTRICT_NODAL_OFFICER'
                                          ELSE 'STATE_NODAL_OFFICER' END
        AND (o.jurisdiction_state IS NULL
             OR (o.jurisdiction_state = a.jurisdiction_state
                 AND (o.jurisdiction_district IS NULL OR o.jurisdiction_district = a.jurisdiction_district))));
SELECT count(*) FROM applications WHERE jurisdiction_district IS NULL;
SELECT count(*) FROM applications
 WHERE current_stage IN ('SUBMITTED', 'INO_VERIFIED', 'DNO_VERIFIED', 'DEFECTIVE')
   AND district_reviewers_available(jurisdiction_state, jurisdiction_district) IS NOT TRUE;
SELECT count(*) FROM applications
 WHERE current_stage IN ('SUBMITTED', 'INO_VERIFIED', 'DNO_VERIFIED', 'DEFECTIVE')
   AND district_reviewers_available(jurisdiction_state, jurisdiction_district) IS TRUE
   AND institution_reviewer_available(jurisdiction_state, jurisdiction_district, institution_code) IS NOT TRUE;
`).split('\n');
actual.orphaned_applications = Number(orphans);
actual.no_district = Number(noDistrict);
actual.unassigned_district_sql = Number(unassignedSql);
actual.unassigned_institution_sql = Number(unassignedInstitutionSql);
actual.demo_accounts = Number(acc);
actual.demo_applications = Number(apps);
actual.demo_documents = Number(docs);

const login = await call('POST', '/auth/login', null, {
  email: 'sno.jharkhand.demo@example.org',
  password: ENV.DEMO_PASSWORD,
});
if (!login.ok) {
  console.error(`Sign-in as the demo state officer failed: HTTP ${login.status}`);
  process.exit(1);
}
const token = (await login.json()).access_token;
const funnelRes = await call('GET', '/analytics/funnel?from=2026-08-01&to=2026-10-31', token);
const funnel = await funnelRes.json();
const step = (name) => funnel.steps?.find((s) => s.step === name)?.count;
actual.funnel_submitted = step('submitted');
actual.funnel_selected = step('selected');
actual.funnel_sanctioned = step('sanctioned');
actual.funnel_held = funnel.held?.count;
const queue = await (await call('GET', '/applications/queue', token)).json();
actual.unassigned_district = queue.unassigned?.count;
actual.unassigned_institution = queue.unassigned_institution?.count;

let ok = true;
console.log('\n== Demo summary (expected values from docs/DEMO.md)');
for (const [k, want] of Object.entries(EXPECTED)) {
  const got = actual[k];
  const pass = Array.isArray(want) ? want.includes(got) : got === want;
  ok &&= pass;
  const shown = Array.isArray(want) ? want.join(' or ') : want;
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${k.padEnd(22)} ${String(got).padStart(4)}  (expected ${shown})`);
}

const file = docId ? await call('GET', `/documents/${docId}/file`, token) : null;
const bytes = file?.ok ? (await file.arrayBuffer()).byteLength : 0;
const fileOk = !!file?.ok && bytes > 0;
ok &&= fileOk;
console.log(
  `  ${fileOk ? 'ok  ' : 'FAIL'} demo document opens     ${file ? `HTTP ${file.status}, ${file.headers.get('content-type')}, ${bytes} bytes` : 'no document row'}`,
);
console.log(ok ? '\nDemo state matches docs/DEMO.md.' : '\nDemo state does NOT match docs/DEMO.md.');
process.exit(ok ? 0 : 1);
