# Portal tests

These tests drive both portals in a real browser against the real API. They use Node's own test
runner and the `playwright-core` package the officer portal already has: nothing new to install,
and everything runs offline. The browser is the installed Microsoft Edge (`E2E_BROWSER=chrome`
uses Chrome).

| File | What it covers |
|---|---|
| `sign-in` | wrong password, sign in, sign out, pages closed to visitors, a student kept out of the officer portal |
| `journey` | register, consent, the four-step form, documents, three officer checks, selection, the committee's exclusion, the final list, both results, a scheme the State pays |
| `review` | document checks beside the scan, a fraud hold, return for correction and back |
| `reasons` | a poor photo gets a retake request without holding the application; an automatic refusal shows the rule, both values and what to do, to the student and (without the student's value) the officer; sending it again unchanged is refused again |
| `cross-checks` | each document says what it is; a parent's income certificate is explained and is no conflict; marks that do not add up; one marksheet in two rows, and marksheets too close in time; a document sent after the automatic check still compared with the student's record |
| `look-at` | the officer's "What to look at" list: every problem found, under its document, in English and Hindi; nothing when nothing was found |
| `payments` | sanction, due instalments sent once, who may not, the result, the student's view |
| `renewals` | send back, correct, confirm, year limit, approve, a new renewal |
| `grievances` | raise, start, resolve, not upheld, the student's view |
| `notifications` | the officer's unread count, plain wording, opening the work, mark all as read, who has no list |
| `accessibility` | axe on the main signed-in pages in English and Hindi, a 320 px phone, Windows high contrast |

## Run them

**The tests change data. Use a disposable copy of the demo, never the one you present.** The runner
refuses to start unless the API on port 3000 belongs to a compose project named `vstest` (or
`E2E_PROJECT`, whose name must contain "test") and runs with `ML_MODE=mock`.

From `backend/` in Git Bash. Only one stack can use the ports, so stop yours first:

```bash
COMPOSE_PROJECT_NAME=<your project> docker compose stop
ML_MODE=mock COMPOSE_PROJECT_NAME=vstest bash scripts/restore-demo.sh ../.demo-backups/<timestamp>
```

Start both portals (`pnpm dev` in `frontend/STUDENT` and `frontend/ADMIN`), then from `frontend/`:

```bash
DEMO_SEED_DIR=<folder with demo.env> node tests/run.mjs                    # all, about a minute
DEMO_SEED_DIR=<folder with demo.env> node tests/run.mjs journey payments   # only these files
```

`pnpm test:portals` in either portal does the same. Afterwards remove the copy and start your own again:

```bash
COMPOSE_PROJECT_NAME=vstest docker compose down -v
COMPOSE_PROJECT_NAME=<your project> docker compose up -d
```

- Restore again before a second full run: a selection, a sanction and a payment happen only once.
- `STUDENT_URL`, `ADMIN_URL` and `API_URL` change the addresses. They must be on this computer, and
  the API must list the portals in `CORS_ORIGINS`.
- `DEMO_PASSWORD` is read from `demo.env` and never printed.
- After a failure in a file whose tests build on each other, the rest are skipped: read the first failure.
