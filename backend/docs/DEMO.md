# VIDYASETU demo dataset

This is a small, realistic, synthetic dataset for the prototype video. It is data only: no
backend code, migration or configuration was changed to load it. It was loaded through the real
API routes, so encryption, match hashes, audit rows and row-level security behave as in
production. The one exception is the labelled backdating step described below.

**Files**
- `scripts/demo/rebuild-demo.sh` / `rebuild-demo.ps1` build the whole demo state from a fresh clone (below).
- `scripts/demo/seed-demo.mjs` loads the dataset.
- `scripts/demo/check-demo.mjs` is a read-only check: counts plus the dashboards as a state officer.
- `scripts/demo/summary-demo.mjs` is a read-only pass/fail check against the numbers in this file; it also opens one demo document.
- `scripts/demo/render_docs.py` renders the synthetic documents.
- `scripts/demo/ocr_showcase.py` runs real OCR on library documents; no applicant is involved.
- `scripts/backup-demo.sh` / `.ps1` and `scripts/restore-demo.sh` / `.ps1` save and bring back the built state.

**Local state (outside the repository, in `../.demo-seed/` next to `backend/`, or `DEMO_SEED_DIR`)**
- `demo.env`: `DEMO_PASSWORD` (every demo account), `ADMIN_EMAIL` / `ADMIN_PASSWORD` (the SUPER_ADMIN that provisions officers) and `API_BASE`. The rebuild script creates it with random passwords if it is missing. Never commit it.
- `state.json`: the seed's ledger of refresh tokens and completed steps.
- `logins.md`: every demo account and its scenario.
- `docs/`: the rendered document images.

## Build the demo from a fresh clone

Needs Docker, Node.js 22+ and `backend/.env` (copy `.env.example`). From `backend/`:

```bash
scripts/demo/rebuild-demo.sh                                            # Git Bash / Linux / macOS
powershell -ExecutionPolicy Bypass -File scripts\demo\rebuild-demo.ps1    # Windows PowerShell
```

What it does, in order:
1. Creates `demo.env` with random passwords if it does not exist (an existing file is used as is).
2. `docker compose up -d --build` with `ML_MODE=mock`. The `db-migrate` service applies every migration and the schemes; MinIO buckets are created on start.
3. Waits for `/health/ready`.
4. Creates the SUPER_ADMIN from `demo.env` with `api/scripts/create-super-admin.ts` (the API cannot create one, by design). "Already exists" is fine.
5. Runs the seed (API calls, documents uploaded into MinIO, the labelled backdating below), then `check-demo.mjs` and `summary-demo.mjs`.

The seed is idempotent: run the script again and it changes nothing. It needs `ML_MODE=mock`, because the mock reads the values the documents carry. Afterwards `docker compose up -d api` returns the api to the `.env` setting.

`summary-demo.mjs` must end with `Demo state matches docs/DEMO.md.` It checks:
- 77 demo accounts, 60 applications and 402 documents (644 for a backup made before 2026-12-06; see "Documents: 402, not 644" below);
- the funnel as the state officer (submitted 60, selected 28, sanctioned 11, held 4);
- no application orphaned at a review stage, none without a district, and empty "Unassigned district" and "Unassigned institution" lists (the state officer's queue, and the same counts in the database);
- that one demo document opens through `GET /documents/:id/file`.

Measured on a laptop (2026-12-06, fresh volumes, images already pulled): rebuild about 580 s, of which the seed took about 560 s.

## Back up and restore

Do this once the demo is built, and keep the folder. A restore is much faster than a rebuild.

```bash
scripts/backup-demo.sh                                   # or: powershell -File scripts\backup-demo.ps1
scripts/restore-demo.sh ../.demo-backups/<timestamp>     # or: powershell -File scripts\restore-demo.ps1 <dir>
node scripts/demo/summary-demo.mjs                       # confirm the numbers
```

**Backup** writes `../.demo-backups/<timestamp>/` (or `DEMO_BACKUP_DIR`), which is git-ignored:
- `db.dump`: `pg_dump -Fc`.
- `minio-data.tgz`: the whole MinIO volume, i.e. every uploaded document.
- `manifest.txt`: time, compose project, migration head, row counts and sha256 sums.

The api and MinIO are stopped for the few seconds the copy takes, so the database and the files match. Secrets (`.env`, `demo.env`) are not copied: keep `demo.env` to sign in after a restore.

A backup made before a newer migration can still be restored: tables the backup does not contain (for example `institutions`, added after Step 3b) are dropped first, then the api re-runs the newer migrations on start and re-creates them. Without this, the newer table's audit triggers block `pg_restore --clean` and the restore rolls back (nothing is changed).

**Restore** replaces the database and **every** MinIO object of the compose project:
1. It checks the sha256 sums.
2. It prints a warning with the current row counts.
3. It asks you to type the project name. `--yes` / `-Yes` skips this; use it only in a script you have checked.

It works on an empty project (fresh volumes) or an existing one. The `.sh` and `.ps1` versions read each other's backups.

Measured (2026-12-06, 644 documents): backup 20 s; restore into wiped volumes 40-42 s, all four combinations of sh and ps1 tested. After each restore, `summary-demo.mjs` passed.

Measured again after the Step 3 changes (2026-12-06, sh): a fresh rebuild (402 documents) passed `summary-demo.mjs`; its backup took 14 s and its restore 35 s. Restoring the backup made before Step 3 (644 documents) took 39 s: the new migration was applied on start (3 place-name triggers), and `summary-demo.mjs` passed too.

**Settings both honour.**
- `COMPOSE_PROJECT_NAME` (default `vidyasetu`) picks the stack. A second copy, e.g. `vsdemo`, keeps your own data apart.
- `API_HOST_PORT` (default 3000) is used for the readiness probe.
- `MINIO_CONSOLE_HOST_PORT` moves the MinIO console off 9001 if something else holds that port.
- `BACKUP_HELPER_IMAGE` (default `postgres:16.15-bookworm`, already pulled for the stack) runs tar.

**Reset the demo.** Restore the backup. Without one: `docker compose down -v`, then rebuild. If `demo.env` is kept, delete `state.json` and `logins.md` next to it first, since their refresh tokens belong to the removed data.

Redis holds no demo data.

## What was loaded (counts)

Every demo account is `<name>.demo@example.org`. Nothing is tagged in `test_fixtures`, so analytics show the demo data by default. The existing test fixtures are untouched and still excluded.

| Table | Demo rows |
|---|---|
| accounts (17 officers + 60 applicants; the SUPER_ADMIN is not counted) | 77 |
| consent records (3 purposes x 60, notice 2026-10-v1) | 180 |
| applications (academic year 2025-26) | 60 |
| documents (generated, synthetic; one per required document) | 402 |
| workflow transitions / decision records | 173 / 111 (6 decisions from bulk actions) |
| deficiencies / items | 6 / 6 |
| fraud flags | 4 |
| selection lists (final) / entries / committee decisions | 3 / 28 / 7 |
| selections (11 confirmed) / sanction orders | 28 / 11 |
| disbursement instalments | 27 |
| renewals (1 approved, 1 pending) | 2 |
| SLA breaches recorded by the sweep | 12 |
| notifications to demo accounts | 858 (1,152 in a backup made before 2026-12-07) |
| demo rows tagged as fixtures | 0 |

**Documents: 402, not 644 (measured 2026-12-06).** Until Step 3 each scheme's checklist listed most documents twice, once by its descriptive label and once by its canonical key (`income_certificate`), and the seed uploaded a file for every row: 644 files. The checklist now lists each document once (a key row is dropped when a required row of the same document type covers it, `form-schema.ts`), so the seed uploads one file per required document:
- NFST 6 per applicant (120);
- TOP_CLASS 7 (127, one of them the renewed income certificate of A37's resubmission);
- POST_MATRIC 7 (155, one of them A59's renewed certificate).

A backup made before then still holds 644 files. Restored, each file that went to a dropped row is shown under the row that now covers it. Nothing is deleted, and the summary accepts either count.

**Other counts that changed with it.**
- **Notifications: 5,104 -> 1,152.** The difference is exactly the 3,952 `officer.document_needs_review` notices. The old duplicate rows and unread values sent almost every document to an officer. Now the documents read cleanly, and no such notice is sent.
- **Notifications: 1,152 -> 858 (2026-12-07, UI Stage 0).** The difference is exactly the 294 notices institute officers received about other institutions' applications in their district. Institute officers still receive all 162 notices about their own institution (`scripts/proofs/ui0/notification-scope.sql`: 0 about another institution).
- **Deficiency items: 10 -> 6.** The items now name one row per document, not the label and key rows both.
- **Bulk decisions: 8 -> 6.** See "Bulk actions" below.

Every other number is unchanged.

**By scheme and stage:**

| Scheme | INO_VERIFIED | DNO_VERIFIED | SNO_VERIFIED | MINISTRY_APPROVED | DEFECTIVE | REJECTED | Total |
|---|---|---|---|---|---|---|---|
| NFST (Ph.D years 1-5) | 2 | 2 | 2 | 12 | 1 | 1 | 20 |
| TOP_CLASS | 4 | 2 | 2 | 7 | 2 | 1 | 18 |
| POST_MATRIC | 6 | 3 | 1 | 9 | 2 | 1 | 22 |

Stage names follow the workflow: `INO_VERIFIED` means the application is waiting for the institute officer, `DNO_VERIFIED` for the district officer, and so on.

**Where the applicants come from.** Three districts of Jharkhand (Gumla, Khunti, Lohardaga) and eight **synthetic** institutions, JH-GUM-01..03, JH-KHU-01..02 and JH-LOH-01..03, with 5-10 applications each.

**Academic year: 2025-26.**
- No test fixture uses this year. So the selection lists, fairness view and funnel contain only demo applicants.
- The academic year on an application is free text. It is not tied to scheme version dates.
- The renewals are for 2026-27.

**Money:**
- NFST pays quarterly: 5 sanction orders give 20 instalments, and the renewal approved for 2026-27 adds 4, so 24 in all (Rs 27.24 lakh).
- TOP_CLASS pays yearly: 3 instalments (Rs 1.23 lakh).
- POST_MATRIC is **forwarded to the State** for payment: its 3 sanction orders have no platform instalments. The funnel shows these awards as `state_dbt`.
- Every instalment is PENDING. No payment has been initiated.

## Scenarios (who shows what)

The full list, with emails, is in `../.demo-seed/logins.md`. The applicants the click-path uses:

| Key | Applicant (synthetic) | Scheme | What it shows |
|---|---|---|---|
| A01 | a01.kusum.beck.demo@example.org (Hindi) | NFST year 1 | selected -> confirmed -> sanctioned -> quarterly schedule; renewal for 2026-27 **approved** |
| A02 | a02.prem.bage.demo@example.org (Hindi) | NFST year 2 | sanctioned; renewal for 2026-27 **submitted, pending** (endorse live) |
| A22 / A49 | a22.reshma.tigga / a49.reshma.tigga | TOP_CLASS / POST_MATRIC | **benign look-alike**: same name, different date of birth, district and bank account - **no flag** |
| A23 | a23.niranjan.dang (Hindi) | TOP_CLASS | refused by the automatic eligibility gate (income above the Rs 6 lakh ceiling) -> DEFECTIVE |
| A27 | a27.leela.dang (Hindi) | TOP_CLASS | **committee override**: computed SELECTED, excluded with a reason -> final NOT_SELECTED |
| A36, A58 | a36.darsan.tigga, a58.kamla.tigga | TOP_CLASS, POST_MATRIC | itemised deficiency: **expired income certificate** (issued 2024-03-12), still DEFECTIVE |
| A37 | a37.rosalin.kispotta | TOP_CLASS | expired certificate -> **resubmitted** a current one -> back with the institute, item RESOLVED |
| A59 | a59.janki.bilung | POST_MATRIC | resubmitted and then verified onward (DNO_VERIFIED) |
| A20, A60 | a20.neha.mahli, a60.sheela.guria | NFST, POST_MATRIC | officer-raised item: ST certificate not attested |
| A53 + A54 | a53.urmila.kongari, a54.bishnu.beck | POST_MATRIC | **one bank account typed two ways** (`SBIN0007781:31245678901` / `sbin0007781 3124-5678-901`) -> SHARED_BANK_ACCOUNT, HIGH, both held |
| A55 + A56 | a55.gyan.tuti, a56.dipti.kispotta | POST_MATRIC | **the same file** uploaded by both -> DUPLICATE_FILE_HASH, HIGH, both held |
| A19, A35, A57 | | NFST, TOP_CLASS, POST_MATRIC | rejected (district / institute) with remarks |

**Officers:**
- Ministry: `ministry.demo@example.org`.
- State nodal officer: `sno.jharkhand.demo@example.org`.
- District nodal officers: `dno.{gumla,khunti,lohardaga}.demo@example.org`, plus `dno.jharkhand.demo@example.org` (Gumla).
- Institute nodal officers: `ino.<institution code, lower case>.demo@example.org` (8), plus `ino.jharkhand.demo@example.org` (JH-GUM-01).
- Committee: `committee.jharkhand.demo@example.org`.
- Auditor: `auditor.jharkhand.demo@example.org`.
- SUPER_ADMIN: `ADMIN_EMAIL` in `demo.env` (the rebuild script uses `superadmin@example.org`). It is created by `create-super-admin.ts` and is not part of the demo data.

**Password:** every demo account uses `DEMO_PASSWORD` in `../.demo-seed/demo.env`. It is never committed.

**Bulk actions (measured 2026-12-06).** Two institute officers (JH-GUM-01, JH-KHU-02) verify their queue with one bulk action each.
- JH-GUM-01: 3 requested, 2 verified, 1 skipped.
- JH-KHU-02: 5 requested, 4 verified, 1 skipped.
- The workload view counts the 6 decisions as `bulk_actions = 6`.
- The two skipped applications show "Skipped: Needs review: an individual eligibility check" (`NEEDS_INDIVIDUAL_ELIGIBILITY_REVIEW`):
  - A39 (name mismatch);
  - A31 (unreadable certificate).
- A bulk action never confirms an eligibility review. The institute officer then verifies each skipped application on its own, with `eligibility_review_confirmed` and a written reason (recorded on the decision record).

**Eligibility reviews (deliberate mix).** Most applications are clean, and the automatic gate sends 8 of 60 to an individual review. Each one fails a rule check on a document's content:

| Applicant | Why the gate flagged it | Outcome |
|---|---|---|
| A39 (JH-GUM-01) | income certificate issued in the father's name: `name_match` fails | skipped by bulk, then confirmed: "Income certificate is issued in the father's name; relationship confirmed from the ration card on file." |
| A31 (JH-KHU-02) | bona fide certificate with an illegible institution stamp: `institution_match` not read | skipped by bulk, then confirmed with the reason "stamp illegible in the scan; checked against the original" |
| A50 (JH-LOH-01) | domicile certificate names another district: `domicile_district_match` fails | confirmed with the reason "the family moved, the tehsil record confirms Jharkhand domicile" |
| A59 | expired income certificate, renewed after a deficiency | confirmed with the reason "renewed certificate is current" |
| A36, A58 | expired income certificate | still DEFECTIVE (deficiency open) |
| A37 | expired, resubmitted | waiting at the institute, flag open |
| A56 | the duplicate file carries A55's name | waiting at the institute, flag open (and held for fraud review) |

## What was backdated (the only owner-level write)

The seed submits the applications in six weekly **waves**: 17, 24 and 31 Aug, and 7, 14 and 24 Sep 2026. At most 4 per institution per wave, below the institution-surge threshold.

After each wave, a labelled SQL block (`backdateWave` in `seed-demo.mjs`, run as the database owner) moves each new demo application back to its planned submission time. Exactly:

- `applications.submitted_at` and `created_at` are shifted.
- `applications.stage_entered_at` / `stage_due_at` are shifted too, but only while the application is still in the stage it entered at submission.
- The `workflow_transitions.created_at` rows written at submission (the automatic eligibility gate) are shifted.
- `documents.created_at` / `updated_at` of the documents uploaded with the submission are shifted.
- Nothing else, and only rows of `*.demo@example.org` applicants.

Because these tables are audited, each shift also appears in the audit log as an UPDATE with no actor. Both chains verify.

**Not backdated:** every officer action (verification, deficiency, selection, sanction) happened on the day of seeding. So:
- The **SLA view** shows long institute stages: a median of about 99 days when seeded on 2026-12-09 (it grows with the seeding date, because submissions are backdated to August to October), with 48 of 49 completed stays past the 7-day SLA.
- The district and state stages show 0-hour stays.
- The funnel and the submission counts are spread over the six weeks.

## Click-path (the two portals)

Start the stack (above), then each portal in its own terminal: `cd frontend/STUDENT && pnpm dev` (http://localhost:5173) and `cd frontend/ADMIN && pnpm dev` (http://localhost:5174). Every account below signs in with `DEMO_PASSWORD` from `demo.env`. Application numbers are generated by each rebuild, so the steps name applicants (A01, A20...) rather than numbers: the officer lists and the student's "My Applications" show the current number.

Every screen opens with a "What this page is for" panel (what the page does, what you can do, what happens next). Multi-step tasks show "Step n of m" with a short checklist, terms have a small (i) tip, and every status has a "Why:" line. Use them as the narration.

**Correction deadlines run out 15 days after seeding.** From then on, steps 6 and 7 also show "Overdue" and "The target date has passed"; the student can still upload and send the correction. For a clean picture, rebuild the demo less than 15 days before recording.

Steps marked **(live)** change the demo data. Do them last, or restore the backup afterwards (`scripts/restore-demo.sh <backup>`).

**Student portal (indigo), http://localhost:5173**

| # | Who | Where | What to show |
|---|---|---|---|
| 1 | nobody signed in | Home, then Schemes, then a scheme | all five schemes (the demo applicants use three: NFST, TOP_CLASS and POST_MATRIC); each scheme's rules in plain words and the documents it needs |
| 2 | nobody | Eligibility | answer a few questions: which rules you meet and which you do not, per scheme; nothing is saved |
| 3 | nobody | Track | enter A01's application number: eight progress steps and their dates, nothing personal |
| 4 | A01 a01.kusum.beck (her saved language is Hindi; switch with EN at the top) | My Applications, then the application | sanctioned NFST fellowship: the steps from submission to payment, what the current status means, and the offices handling it with their (synthetic) helpdesk contacts |
| 5 | A01 | Selection result | selected, with rank and seat category |
| 6 | A20 a20.neha.mahli | My Applications, then Returned for correction | returned, not rejected: the officer's item: the ST certificate is not signed or stamped by the issuing authority; what to upload and by when |
| 7 | A36 a36.darsan.tigga | Returned for correction | the automatic check found the income certificate older than the scheme allows (issued 2024-03-12) |
| 8 | A01 | Apply | the four-step form with its step guide (open it and leave; nothing is submitted until the last step) |

**Officer portal (teal), http://localhost:5174**

| # | Who | Where | What to show |
|---|---|---|---|
| 9 | ino.jh-gum-01 (institute) | Dashboard, then Applications | only this institute's applications; the count cards open filtered lists; due dates |
| 10 | ino.jh-gum-01 | open an application, then Documents, then View document, then Show the original file | each document's automatic checks (Pass / Fail with a reason) next to the original scan; zoom |
| 11 | ino.jh-khu-01 | Applications, flagged: A53 | held for fraud review: one bank account typed two ways (shared with A54). The verify action is blocked while held |
| 12 | dno.gumla (district) | Dashboard | the district's waiting, flagged and held counts |
| 13 | sno.jharkhand (state) | Dashboard, then Applications, then any application, then Documents | the whole pipeline by stage; opening an original document as the state officer (checked for Stage 5: the file loads, 1440 and 390 wide) |
| 14 | sno.jharkhand | Reports | district-wise and scheme-wise counts and amounts, bars and tables; small counts shown as "fewer than 5"; CSV / Excel export |
| 15 | sno.jharkhand | Grievances | the officer view to start and close a grievance (the demo has none, so the empty state shows) |
| 16 | committee.jharkhand | Awards & Payments, then Merit list approvals | the three final lists; in TOP_CLASS, A27 computed as selected and excluded by the committee, with the reason under the decision |
| 17 | ministry.demo | Awards & Payments, scheme NFST, year 2025-26 | five steps: run selection, merit list (12, sanctioned or not yet), sanction, start payment (the instalment schedule), payment status; CSV at each step |
| 18 | ministry.demo | same, scheme POST_MATRIC, step 4 | "Paid by the State through DBT": nothing is sent from the platform, so there is no Start payments button |
| 19 (live) | ministry.demo | NFST, step 4, Start payments | confirm: each sanctioned student's next **due** instalment goes to the mock PFMS; the button is disabled while it runs. Sanction the 7 waiting students in step 3 first to show more payments. No instalment is paid twice or before its due date. Step 5 shows the result; a failed payment shows the bank's reason and can be started again in step 4 |
| 20 | ministry.demo | Schemes | the scheme editor in four steps: basic details, eligibility rules, required documents, dates and budget |
| 21 | auditor.jharkhand | Audit, then Verify integrity | a green "Pass: the record is intact" over every entry; the activity log with filters (date, kind of record, action, role, application number) and CSV |
| 22 | auditor.jharkhand | Audit, then Access records | who viewed which document, and refused actions (a verify tried on a held application shows here) |
| 23 | A01 (student portal) | Yearly renewal | the 2026-27 renewal approved, step by step; the 2027-28 one opens when that academic year starts |
| 24 (live) | ino.jh-loh-02 | Awards & Payments, then Yearly renewals | A02's progress report for year 3: Confirm report sends it to the Ministry. To show the correction loop first: Send back with a reason (the student gets 15 days; a missed date shows as overdue but stays open); A02 gets a notification (My Applications), corrects the report under Yearly renewal and sends it again |
| 25 (live) | ministry.demo | same page | Check year limit, then Approve renewal: 4 more quarterly instalments are scheduled. Stop award needs a reason, which the student sees |
| any | any reviewing officer | Notifications (top right) | what reached this officer, newest first, each leading to its page; "Still waiting for you" marks applications that need action now. The seed leaves them all unread; opening one marks it read |

Hindi: the language switch at the top of every page changes the whole portal. The Hindi text is machine-drafted and not yet reviewed.

### API-level path (Swagger)

The same story one level down, for a technical audience, in the **Swagger UI** at `http://127.0.0.1:3000/docs`:
1. Log in with `POST /api/v1/auth/login` (email + password).
2. Press **Authorize** and paste the `access_token`.

The path is written without the `/api/v1` prefix. Replace each `<id>` with the application id from the previous step's response.

| # | Login | Screen (route) | Expected result | ML |
|---|---|---|---|---|
| 1 | a01.kusum.beck (applicant) | `GET /applicants/me`, `GET /applicants/me/consents`, `GET /notifications` | profile with masked identifiers; 3 consents GIVEN for notice 2026-10-v1 (Hindi texts); notices in Hindi | mock ok |
| 2 | a01 | `GET /applications`, then `GET /applications/<id>/documents` | one NFST 2025-26 application, MINISTRY_APPROVED; the checklist filled with generated documents, each with extracted fields | extracted values: mock reads them from the file's marker; **real ML** reads them from the pixels |
| 3 | a01 | `GET /applicants/me/data-export` | the applicant's own data, identifiers masked, exclusions stated | mock ok |
| 4 | ino.jh-khu-02 (institute) | `GET /applications/queue`, then `GET /applications/<id>/sla-status` | the applications of JH-KHU-02 waiting at the institute stage (2; since Step 3b an institute officer sees only its own institution, so the third Khunti one, JH-KHU-01's, is not listed); the stage due date of one | mock ok |
| 5 | ino.jh-loh-03 | `GET /applications/<A36>/deficiencies` | one itemised deficiency: income certificate expired (issued 2024-03-12) | mock ok; the **marked crop** of the problem area needs **real ML** (mock returns no boxes) |
| 6 | ino.jh-khu-02 | `GET /applications/<A37>/deficiencies` | the same problem, RESOLVED after the applicant uploaded a current certificate; application back at the institute | mock ok |
| 7 | ino.jh-khu-01 | `GET /applications/<A53>/fraud-flags`; then `POST /applications/<A53>/verify` | SHARED_BANK_ACCOUNT, HIGH, held; the verify is refused with 409 FRAUD_REVIEW_PENDING (a recorded denial) | mock ok |
| 8 | ino.jh-gum-01 | `GET /applications/<A55>/fraud-flags` | DUPLICATE_FILE_HASH, HIGH (same file as A56) | mock ok |
| 9 | ino.jh-loh-03 / ino.jh-khu-01 | `GET /applications/<A22>/fraud-flags`, `<A49>` | no flags: same name, different person | mock ok |
| 10 | committee.jharkhand | `GET /selection-lists?academic_year=2025-26`, `GET /selection-lists/<TOP_CLASS list>` | three FINAL_PUBLISHED lists; in TOP_CLASS, A27 computed SELECTED, committee EXCLUDE with its reason, final NOT_SELECTED | mock ok |
| 11 | ministry.demo | `GET /selections?scheme=NFST&academic_year=2025-26`; `GET /sanction-orders/<id>`, `GET /sanction-orders/<id>/pdf` | confirmed selections; the sanction order, its SHA-256 and QR code | mock ok |
| 12 | ministry.demo | `GET /applications/<A01>/disbursements` (NFST), `<TOP_CLASS sanctioned>`, `<POST_MATRIC sanctioned>` | NFST: quarterly instalments; TOP_CLASS: one yearly; POST_MATRIC: none (forwarded to the State) | mock ok |
| 13 (live) | ministry.demo | `POST /disbursements/<an NFST instalment>/initiate` | the instalment goes to PFMS (**mock adapter**); the funnel's `disbursed` becomes 1 | mock PFMS |
| 14 (live) | ino.jh-loh-02, then ministry.demo | `POST /renewals/<A02 renewal>/endorse`, `POST /renewals/<id>/continuation-check`, `POST /renewals/<id>/decide` | the pending year-3 renewal endorsed, checked against the frozen tenure rule, approved; 4 more quarterly instalments | mock ok |
| 15 | sno.jharkhand (state) | `GET /analytics/funnel?from=2026-08-01&to=2026-10-31` | submitted 60, verified 28, selected 28, sanctioned 11, disbursed 0 (before step 13), state_dbt 9, held 4 | mock ok |
| 16 | sno.jharkhand | `GET /analytics/sla?…`, `GET /analytics/fraud?…`, `GET /analytics/workload?…` | SLA stays and breaches per stage; 2 fraud types / 4 held; officer actions by role, bulk_actions 6. For the workload view set `to` to a date after the seeding day: officers acted on that day, so a window ending 2026-10-31 is empty | mock ok |
| 17 | sno.jharkhand | `GET /analytics/fairness?scheme=NFST&academic_year=2025-26` (and TOP_CLASS, POST_MATRIC); `…/export.pdf` | NFST: 20 applied, 12 selected; breakdowns by category, gender, PwD status, district and institution type, small cells suppressed; PDF export | mock ok |
| 18 | auditor.jharkhand | `GET /audit/verify`, `GET /document-access`, `GET /authorization-denials` | both chains verify; who viewed which document; refused actions (step 7 among them) | mock ok |
| 19 (optional) | none (ml container) | `scripts/demo/ocr_showcase.py` on a library document | real OCR on a real scanned certificate: type, fields, confidence | **real OCR** |

The generated documents carry both the text drawn in the pixels and a mock marker with the same values:
- With `ML_MODE=mock` (the default in `.env.example`), the extracted values come from the marker.
- With `ML_MODE=real` (in `.env`, then `docker compose up -d api`), the real OCR reads the same values from the pixels.

The seed was run in mock mode. Its data do not change if ML is switched afterwards.

### Real-library documents: OCR showcase set (separate)

The scanned documents under `docs/` are **not** attached to any demo applicant, and they are not in git:
- 10TH_CERTIFICATES 29, 12TH_CERTIFICATES 32, ADMISSION_LETTERS 31, BANK_PASSBOOKS 23;
- BONAFIDE_CERTIFICATES 27, DISABILITY_CERTIFICATES 18, FEE_STRUCTURE 32, INCOME_CERTIFICATES 27, ST_CERTIFICATES 24.

They are only for step 19: real OCR straight through the ml service. They may identify real people, so show them only as the recording needs.

## What the demo must not claim

- **SLA durations are placeholders:** 7 / 7 / 10 / 15 / 15 days, hard-coded in `STAGE_SLA_DAYS` with no scheme source. The SLA picture is also shaped by backdating submissions only (see above).
- **Hindi texts are machine-drafted and unreviewed:** notices, consent texts and messages (docs/TRANSLATION_REVIEW.md). The consent texts also need legal review.
- **Erasure is recorded only:** nothing is deleted on request (docs/PRIVACY.md, M70).
- **Documents and ML:**
  - The applicants' documents are synthetic, generated images, and "extraction" in the recorded run is the mock (ML_MODE=mock).
  - Real OCR is shown only in step 19, on library documents.
  - Fraud scores and fuzzy identity matching are uncalibrated (hand-built cases only).
- **External services:**
  - PFMS, DigiLocker, NSP and Aadhaar authentication are **mock adapters**.
  - No money moves. Every instalment is a schedule; an "initiated" payment goes to the mock PFMS.
- **Front end:** the two portals are prototypes on the real API. The demo runs them locally with Vite dev servers. The hosted copies (Vercel, with the api on one small server) are prototypes too, not a production service. The scheme editor shows scheme codes and rule ids, because those are what an author edits.
- **Public tracking** (`GET /api/v1/track/<application number>`, student portal "Track an application"): anyone with an application number sees its eight progress steps and their dates, and nothing else (no applicant, institution, place, officer, remark, amount or fraud flag). It reads through the SECURITY DEFINER function `application_public_track()` (migration 20261208090000); no RLS policy changed. 20 lookups per minute per address; unknown numbers are 404.
- **Withdrawing an application** (`POST /api/v1/applications/<id>/withdraw`, UI Stage 2, 2026-12-08): the applicant may withdraw their own application, with a reason of at least 10 characters, at any point before Ministry approval (submitted, with the institute, district or state, or returned for correction). WITHDRAWN is final: no further action, no uploads. The reason is kept with the stage change (`workflow_transitions.metadata.reason`, audited) and the database refuses a withdrawal without one (migration 20261208100000); it is not shown in the history or the public track. After Ministry approval the applicant raises a grievance instead. The demo data has no withdrawn application; `scripts/proofs/ui2/withdraw-contacts.mjs` creates and withdraws one (run it on a disposable state).
- **Office helpdesk contacts** (`GET /api/v1/applications/<id>/contacts`, applicant only): the offices verifying the application, institute first, then the district office, then the state office, each with a helpdesk email, phone and hours. Office helpdesks only, never an officer's own name or contact. Every contact is **synthetic** (`@example.org`, `+91 00000 …` numbers that cannot be dialled); they come from `institutions.helpdesk_*` and the `nodal_offices` table (migration 20261208110000, written by the migration and the seed, read only for the api).
- **Institutions and people are invented:**
  - Names, institutions and certificate numbers are synthetic. No real person's data is in the applicant records.
  - An institute officer sees only its own institution's applications (since Step 3b, 2026-12-07): see "Institute officer scope" below. The district officer still sees the whole district.
  - `institution_code` is typed by the applicant and matched exactly. A code that no institute officer holds lands in "Unassigned institution".
- **Selection:**
  - NFST ranks without a seat cap, so every approved applicant is selected.
  - The committee closed each objection window early, with a reason. No objections were filed.
- **Operations:**
  - The retention job is off (RETENTION_ENABLED=false).
  - Rate limits are per instance.
  - The known limitations in docs/KNOWN_LIMITATIONS.md apply.

## Notes from building the seed

- **API only, except one step.** The only owner-level write is the labelled backdating above.
- **SUPER_ADMIN.** It cannot be created through the API, so the rebuild script creates one with `api/scripts/create-super-admin.ts`, and that account provisions the demo officers. It is not part of the demo data.
- **A23's income.** The first draw registered A23 with income above TOP_CLASS's ceiling. Registration income cannot be changed through the API, so A23 is the demo's gate-refused applicant; the other TOP_CLASS incomes stay under the ceiling. This is fixed in the plan, so a fresh load gives the same result.
- **One row per document (since 2026-12-06).** Scheme rules still refer to documents by canonical key (e.g. `income_certificate`). The checklist shows the key only when no required row of that document type already covers it. Every required row gets one generated document; "(if applicable)" rows are left empty.
- **The gate runs once the documents are in.** `POST /applications` leaves the application in SUBMITTED. The automatic eligibility gate runs at `POST /applications/:id/documents/complete`, once every required document is uploaded and scanned (the seed calls it per application). Since this pass, the gate flags an application for an individual review only on a document's content: a failed rule check, or a mandatory value that could not be read.
- **Photographs and signatures are a visual check.** They are not read by OCR, so they never count as "could not be read" and never flag an application on their own. The checklist row shows "Visual check" (applicant and officer); an officer looks at them.
- **Mock OCR for the newer document types.** Domicile certificates, UGC-NET scorecards and research progress reports now have rule checks:
  - domicile: name, state and district against the registration;
  - UGC-NET: name, and a qualifying result;
  - progress report: name, institution and year.

  In mock mode they return realistic fields, so they pass or fail on what the document says. The seed's markers carry the same values the page shows, including the document type for the classifier. The real ML service still knows only its 8 original types: it is sent no type for these, and their fields are **not built in real OCR** (UNVERIFIED with real ML).
- **Unassigned districts.** An applicant must register with a district (refused otherwise). An application from a district with no active institute and district officer, e.g. Ranchi in this demo, is still accepted and kept at its stage, and `applications.unassigned_district_at` records it in the audit chain. The state and Ministry officers' queue lists it under "Unassigned district" with a warning badge, and the Gumla officers cannot see it. Once officers are provisioned for that district, it leaves the list and reaches their queues. The demo data has none (summary check).
- **Mock identifier defaults.** In mock mode every income certificate would read `MOCK-INC-0001` and every passbook one `MOCK` account unless the file says otherwise. The seed gives each document the applicant's own numbers; without that, the certificate-number detector matches everyone.
- **Institute officer scope (Step 3b, 2026-12-07).** An institute officer (INO) sees the applications of its own institution in its district, and those assigned to it by name; the district, state and national rules are unchanged.
  - Database: one function, `officer_sees_application()` (migration `20261207090000_ino_institution_scope`), holds the national / state / district rule plus the INO's `institution_code`. The 23 officer policies on applications and the tables hanging off them (documents, deficiencies, decisions, scores, selections, sanctions, disbursements, grievances, renewals, SLA breaches, fraud flags, document access log, denials, correction requests, applicants and their profile changes) call it instead of repeating the rule.
  - API: the INO's sign-in token carries its `institution_code`, and every application query adds it (`applicationScopeFor`). Another institution's application in the same district answers 404, as if it did not exist.
  - **Unassigned institution.** An application for an institution with no active INO, in a district that has officers, is accepted and kept at its stage, and `applications.unassigned_institution_at` records it in the audit chain. The state and Ministry officers' queue lists it under `unassigned_institution` with the reason `UNASSIGNED_INSTITUTION` (API only; no screen yet). The district officer still sees it. The demo data has none (summary check).
  - Notifications follow the same scope (UI Stage 0, 2026-12-07): every notification event carries the application's institution, and an INO is notified only about its own institution's applications. The district, state and Ministry officers are notified as before.
  - The fraud-hold check on verify follows it too: an INO gets 404, not "held for fraud review", on another institution's application.
- **Institutions (UI Stage 0, 2026-12-07).** The application form picks the institution from a list (`GET /institutions?state=&district=`, public, read only), and `POST /applications` refuses a code that is not on it, on the field `institution_code`.
  - The list is the `institutions` table: code, name, state, district. The api can only read it. It was filled from the existing institute officers by the migration, and the demo seed writes the 8 synthetic institutions.
  - An institution may have no institute officer (none in the demo). An application for it is accepted and listed as "Unassigned institution" (`scripts/proofs/p3b/api-check.mjs` adds one, JH-GUM-09, to show it).
- **Detection timing.** Fraud detection runs at workflow transitions and before forward actions. The duplicate-file pair waits at the institute, so its institute officer runs the fraud checks once (`POST /applications/:id/fraud-checks`).
- **Reads are logged.** Reading an application's documents is itself a logged view. Once an applicant's documents are complete, the seed notes it in its ledger and does not read them again, so a second run writes nothing.
- **Fixture tagging check.** The Phase 14-17 "zero untagged fixtures" check counts every untagged row. It now also counts the demo rows, which are deliberately untagged.

## Proof

| Check | Result |
|---|---|
| Second run changes nothing | `changes made by this run: none`; row counts of 22 tables and the audit head (seq 8001, hash 859fc3f7…) identical before and after |
| Dashboards as the state officer | funnel, SLA, fraud, workload and fairness (all three schemes) return non-empty numbers: `node scripts/demo/check-demo.mjs` |
| Audit verifier, both chains | CLI `scripts/verify-audit-chain.ts`: ok, audit 8001 rows, denials 133 rows, no break; `GET /audit/verify` as the demo auditor: ok |
| Rebuild from fresh volumes (2026-12-06) | `rebuild-demo.sh`, then backup, `down -v` and restore, sh and ps1 in both directions: `summary-demo.mjs` passed each time |
| UI Stage 0 (2026-12-07) | fresh rebuild (646 s, seed bulk numbers unchanged): `summary-demo.mjs` passed; INO notifications for another institution 0 (294 before), own institution 162 (`scripts/proofs/ui0/notification-scope.sql`). Backup 20261207-013109 restored with sh and ps1 (21-23 s): passed. The Step 3b backup (20261206-224141) restored with sh and ps1: `institutions` dropped and re-created by its migration on start, `summary-demo.mjs`, `api-check.mjs` (including the 400 for a code not in the registry) and the audit chain passed; it keeps the 294 notifications sent before the fix |
| After Step 3b (2026-12-07) | RLS: every officer policy evaluated for every demo officer before and after the migration (`scripts/proofs/p3b/rls-visibility.mjs`): identical rows for every non-INO officer, and each INO kept exactly its own institution's rows; 21 function cases pass (`function-cases.mjs`); through the API (`api-check.mjs`) the JH-GUM-01 INO gets 404 on a JH-GUM-03 application and the reverse, the Gumla DNO and the state officer open both, and a JH-GUM-09 application is listed as an unassigned institution; audit chain verifies. Fresh rebuild (572 s; seed bulk numbers unchanged) and restore of the Step 3 backup (23 s, migration applied on start): `summary-demo.mjs` passed both |
| After Step 3 (2026-12-06) | fresh rebuild (402 documents) and restore of the pre-Step-3 backup (644 documents): `summary-demo.mjs` passed both; a Ranchi application was accepted, listed for the state officer as an unassigned district, and refused (404) to the Gumla INO and DNO |
| UI Stage 5 (2026-12-09) | fresh rebuild into its own compose project (573 s): `summary-demo.mjs` passed; its backup (14 s), `down -v` and restore into empty volumes (29 s): passed again. The portal click-path above was walked on the restored state by a read-only script: every step showed what the table says (step 19, live, not run). As the state officer, an original document opened from Applications > Documents for NFST, TOP_CLASS and the state queue, at 1440 and 390 wide (HTTP 200, image loaded). The stack used before (vsdemo) held one extra withdrawn 2026-27 application left by the UI Stage 2 withdraw proof; it was backed up first and not changed |
| Payments and grievances (2026-12-22) | step 19 and the live actions, run through the portals on a disposable restore (removed afterwards): 7 students sanctioned; 13 due instalments sent once each, nothing before its due date; one bank refusal shown with its reason to the officer and the student, then sent again and paid; six simultaneous starts accepted once; a payment and an application grievance raised, started, and closed as resolved and as not upheld; the held A53 refused on verify and listed in Access records |
| Full rehearsal (2026-12-22) | all 25 portal steps, including the live ones, and API steps 1 to 12 and 15 to 18, on a disposable restore: every step shows what the tables say. Fixed on the way: the committee's reason was not shown (step 16), a scheme paid by the State still offered Start payments (step 18), blank space under the officer's application page, and the workload window of `check-demo.mjs`. Not run: step 19 of the API path (real OCR) |
| RBAC matrix and full e2e | `npm run test:e2e` with the demo data loaded: 3 suites, 1232 tests passed (RBAC matrix 135 routes x 9 principals included) |
