# Step 3b: institute officers see their own institution only

Run from `backend/`, with the demo stack up (`COMPOSE_PROJECT_NAME`, `DEMO_SEED_DIR` set as for the demo scripts).

| Script | What it proves | Writes? |
|---|---|---|
| `rls-visibility.mjs snapshot <file>` then `diff <before> <after>` | Take one snapshot before migration `20261207090000_ino_institution_scope` and one after. The diff proves that every officer policy gives identical rows to every officer that is not an INO, and that each INO keeps exactly its own institution's rows (plus rows assigned to it). | no (temp tables only) |
| `function-cases.mjs` | 21 cases of `officer_sees_application()`, run as app_user: national, state, district, INO own and other institution, by application, by applicant, assigned, no actor. | no |
| `api-check.mjs` | Through the API: the JH-GUM-01 INO gets 404 on a JH-GUM-03 application in the same district, and the reverse; the Gumla DNO and the state officer open both; each INO's queue and list hold only its own institution. Then a JH-GUM-09 application (no INO) is accepted and listed for the state officer as `UNASSIGNED_INSTITUTION`. | yes: one applicant and application. Use a disposable state. |

Each exits 1 on any mismatch. None prints secrets: `api-check.mjs` reads the demo password from `DEMO_SEED_DIR/demo.env`.
