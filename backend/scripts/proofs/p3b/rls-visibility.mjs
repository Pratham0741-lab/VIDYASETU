// Step 3b proof: what every officer can see under each officer RLS policy, policy by policy.
//
//   node scripts/proofs/p3b/rls-visibility.mjs snapshot <out.json>
//   node scripts/proofs/p3b/rls-visibility.mjs diff <before.json> <after.json>
//
// snapshot: for every policy whose expression involves an officer's jurisdiction
// (pg_policies, read live), and for every officer account and two applicants, evaluates
// the policy's own USING and WITH CHECK expressions, as app_user with that actor set,
// against a copy of the table's rows (a temp table aliased as the table, so the table's
// own RLS does not filter the rows being judged; anything the expression reads inside is
// still read under RLS, as in the real policy). Tables with no rows in the demo
// (correction_requests, applicant_profile_changes, authorization_denials) get synthetic
// rows built from applicants / applications. Read only: nothing is written except temp
// tables, dropped with the session.
//
// diff: the Step 3b claim, checked exactly. For every actor that is not an institute
// officer (INO) every policy gives the same rows before and after. For an INO, "after"
// equals "before" restricted to rows that belong to its own institution (or are assigned
// to it), i.e. it loses exactly the rows of other institutions in its district.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'); // backend/

function psql(sql) {
  const r = spawnSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', 'sh', '-c', 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -q -v ON_ERROR_STOP=1'],
    { cwd: REPO, input: sql, maxBuffer: 512 << 20 },
  );
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr.toString()}`);
  return r.stdout.toString();
}
const lit = (s) => (s === null || s === undefined ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`);

// Synthetic rows where the demo has none (same columns the policies read).
const SYNTHETIC = {
  correction_requests: `SELECT p.id AS id, p.id AS applicant_id, p.domicile_state AS jurisdiction_state,
                               p.domicile_district AS jurisdiction_district FROM applicants p`,
  applicant_profile_changes: `SELECT p.id AS id, p.id AS applicant_id, NULL::uuid AS changed_by_account_id FROM applicants p`,
  authorization_denials: `SELECT a.id AS id, a.jurisdiction_state, a.jurisdiction_district,
                                 'APPLICATION'::text AS subject_type, a.id::text AS subject_id FROM applications a`,
};
// How a row reaches its institution(s): the institution(s) an INO must match.
const ROW_INSTITUTIONS = {
  applications: `SELECT id, ARRAY[institution_code] AS inst, assigned_officer_id AS assigned FROM applications`,
  applicants: `SELECT p.id, coalesce(array_agg(a.institution_code) FILTER (WHERE a.id IS NOT NULL), '{}') AS inst, NULL::uuid AS assigned
                 FROM applicants p LEFT JOIN applications a ON a.applicant_id = p.id GROUP BY p.id`,
  correction_requests: `SELECT p.id, coalesce(array_agg(a.institution_code) FILTER (WHERE a.id IS NOT NULL), '{}') AS inst, NULL::uuid AS assigned
                 FROM applicants p LEFT JOIN applications a ON a.applicant_id = p.id GROUP BY p.id`,
  applicant_profile_changes: `SELECT p.id, coalesce(array_agg(a.institution_code) FILTER (WHERE a.id IS NOT NULL), '{}') AS inst, NULL::uuid AS assigned
                 FROM applicants p LEFT JOIN applications a ON a.applicant_id = p.id GROUP BY p.id`,
  authorization_denials: `SELECT id, '{}'::text[] AS inst, NULL::uuid AS assigned FROM applications`,
  fraud_flags: `SELECT f.id, array_remove(ARRAY[a.institution_code, f.institution_code], NULL) AS inst, NULL::uuid AS assigned
                  FROM fraud_flags f LEFT JOIN applications a ON a.id = f.application_id`,
  document_access_log: `SELECT l.id, array_remove(ARRAY[a.institution_code], NULL) AS inst, NULL::uuid AS assigned
                          FROM document_access_log l LEFT JOIN applications a ON a.id = l.application_id`,
};
const appAnchored = (t, col = 'application_id') =>
  `SELECT t.id, ARRAY[a.institution_code] AS inst, a.assigned_officer_id AS assigned FROM ${t} t JOIN applications a ON a.id = t.${col}`;

function snapshot(out) {
  const meta = JSON.parse(
    psql(`SELECT json_build_object(
      'policies', (SELECT json_agg(json_build_object('table', tablename, 'name', policyname, 'cmd', cmd, 'qual', qual, 'check', with_check) ORDER BY tablename, policyname)
                     FROM pg_policies WHERE schemaname = 'public'
                      AND (coalesce(qual, '') || coalesce(with_check, '')) ~ '(jurisdiction|officer_sees_application)'),
      'actors', (SELECT json_agg(json_build_object('id', u.id, 'email', u.email, 'role', r.name, 'officer_id', o.id, 'institution', o.institution_code) ORDER BY u.email)
                   FROM officers o JOIN roles r ON r.id = o.role_id JOIN accounts u ON u.id = o.user_id
                  WHERE u.email LIKE '%.demo@example.org' OR r.name = 'SUPER_ADMIN'),
      'applicants', (SELECT json_agg(json_build_object('id', u.id, 'email', u.email, 'role', 'APPLICANT') ORDER BY u.email)
                       FROM (SELECT u.* FROM applicants p JOIN accounts u ON u.id = p.user_id WHERE u.email LIKE 'a0%.demo@example.org' ORDER BY u.email LIMIT 2) u)
    )::text;`).trim(),
  );
  const actors = [...meta.actors, ...meta.applicants];
  const tables = [...new Set(meta.policies.map((p) => p.table))];
  const parts = [];
  for (const t of tables) {
    const src = SYNTHETIC[t] ?? `SELECT * FROM public.${t}`;
    parts.push(`DROP TABLE IF EXISTS pg_temp.snap_${t}; CREATE TEMP TABLE snap_${t} AS ${src}; GRANT SELECT ON pg_temp.snap_${t} TO app_user;`);
  }
  for (const a of actors) {
    if (SYNTHETIC.applicant_profile_changes && tables.includes('applicant_profile_changes')) {
      parts.push(`RESET ROLE; UPDATE pg_temp.snap_applicant_profile_changes SET changed_by_account_id = ${lit(a.id)};`);
    }
    parts.push(`SET ROLE app_user; BEGIN; SET TRANSACTION READ ONLY;
      SELECT set_config('app.actor_id', ${lit(a.id)}, true), set_config('app.actor_role', ${lit(a.role)}, true) \\g /dev/null`);
    for (const p of meta.policies) {
      for (const [part, expr] of [['using', p.qual], ['check', p.check]]) {
        if (!expr) continue;
        parts.push(`SELECT ${lit(`${p.table}.${p.name}`)} || '|' || ${lit(part)} || '|' || ${lit(a.email)} || '|' ||
          coalesce(string_agg(${p.table}.id::text, ',' ORDER BY ${p.table}.id::text), '')
          FROM pg_temp.snap_${p.table} AS ${p.table} WHERE ${expr};`);
      }
    }
    parts.push('COMMIT; RESET ROLE;');
  }
  // Row -> institution(s), for the diff.
  const inst = [];
  for (const t of tables) {
    const q = ROW_INSTITUTIONS[t] ?? appAnchored(t, t === 'renewals' ? 'parent_application_id' : 'application_id');
    inst.push(`SELECT 'ROWS|' || ${lit(t)} || '|' || coalesce(json_agg(json_build_object('id', id, 'inst', inst, 'assigned', assigned))::text, '[]') FROM (${q}) x;`);
  }
  const lines = psql(parts.join('\n') + '\n' + inst.join('\n')).split('\n').filter(Boolean);
  const result = { taken_at: new Date().toISOString(), actors, policies: meta.policies.map((p) => `${p.table}.${p.name}`), visible: {}, rows: {} };
  for (const l of lines) {
    if (l.startsWith('ROWS|')) {
      const [, t, json] = l.match(/^ROWS\|([^|]+)\|(.*)$/);
      result.rows[t] = JSON.parse(json);
      continue;
    }
    const [policy, part, email, ids] = l.split('|');
    result.visible[`${policy}|${part}|${email}`] = ids ? ids.split(',') : [];
  }
  writeFileSync(out, JSON.stringify(result));
  console.log(`snapshot: ${meta.policies.length} policies x ${actors.length} actors -> ${Object.keys(result.visible).length} evaluations, written to ${out}`);
}

function diff(beforeFile, afterFile) {
  const before = JSON.parse(readFileSync(beforeFile, 'utf8'));
  const after = JSON.parse(readFileSync(afterFile, 'utf8'));
  let ok = true;
  let nonInoOk = true;
  let inoOk = true;
  const fail = (m) => { ok = false; console.log(`  FAIL ${m}`); };
  const samePolicies = JSON.stringify(before.policies) === JSON.stringify(after.policies);
  if (!samePolicies) fail(`policy set changed:\n    before ${before.policies.join(', ')}\n    after  ${after.policies.join(', ')}`);
  const byEmail = new Map(after.actors.map((a) => [a.email, a]));
  let compared = 0;
  let inoRemoved = 0;
  const perPolicy = {};
  for (const [key, was] of Object.entries(before.visible)) {
    const now = after.visible[key];
    if (now === undefined) { fail(`${key}: missing after`); continue; }
    compared += 1;
    const [policy, , email] = key.split('|');
    const table = policy.split('.')[0];
    const actor = byEmail.get(email);
    if (actor?.role !== 'INSTITUTE_NODAL_OFFICER') {
      if (was.join() !== now.join()) { nonInoOk = false; fail(`${key}: changed for a non-INO actor (${was.length} -> ${now.length} rows)`); }
      continue;
    }
    const rows = new Map((after.rows[table] ?? []).map((r) => [r.id, r]));
    const expected = was.filter((id) => {
      const r = rows.get(id);
      return r && ((r.inst ?? []).includes(actor.institution) || (r.assigned && r.assigned === actor.officer_id));
    });
    if (expected.join() !== now.join()) {
      inoOk = false;
      fail(`${key}: INO ${actor.institution} expected ${expected.length} rows (own institution), got ${now.length}`);
    }
    inoRemoved += was.length - now.length;
    perPolicy[policy] = (perPolicy[policy] ?? 0) + (was.length - now.length);
  }
  for (const key of Object.keys(after.visible)) if (!(key in before.visible)) fail(`${key}: new evaluation after`);
  console.log(`compared ${compared} (policy, part, actor) evaluations over ${before.policies.length} policies and ${before.actors.length} actors`);
  console.log(`non-INO actors: identical rows under every policy: ${nonInoOk ? 'yes' : 'NO'}`);
  console.log(`INO actors: exactly their own institution's rows (and rows assigned to them): ${inoOk ? 'yes' : 'NO'}`);
  console.log(`INO actors: rows of other institutions no longer visible: ${inoRemoved} (row-evaluations), by policy:`);
  for (const [p, n] of Object.entries(perPolicy).sort()) console.log(`    ${p.padEnd(80)} -${n}`);
  console.log(ok ? '\nRLS visibility diff: as claimed.' : '\nRLS visibility diff: NOT as claimed.');
  process.exit(ok ? 0 : 1);
}

const [cmd, a, b] = process.argv.slice(2);
if (cmd === 'snapshot' && a) snapshot(a);
else if (cmd === 'diff' && a && b) diff(a, b);
else {
  console.error('usage: rls-visibility.mjs snapshot <out.json> | diff <before.json> <after.json>');
  process.exit(2);
}
