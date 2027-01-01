# VIDYASETU (prototype)

**A scholarship platform for Scheduled Tribe students where every decision can be explained, checked and corrected.**

Built for the Smart India Hackathon 2026. It is a prototype, not an official government portal. The people in the demo are made up, and no money moves.

[Novelty](#novelty) · [What it does](#what-it-does) · [How it works](#how-it-works) · [Technology](#technology) · [Run it](#run-it) · [Tests](#tests) · [Results so far](#results-so-far) · [Limits](#limits)

## The problem

- **Students** may be told only that an application was rejected or is pending, without learning which document or which rule was the problem.
- **Officers** compare scans, names, marks and dates by hand, and can miss a problem when there are many applications.
- **Names cause false alarms and false passes.** "Laxmi" and "Lakshmi" are one person. "Asha Rajesh Verma" and "Neha Rajesh Verma" are sisters.
- **Rules change.** A student should be judged by the version of the guidelines they applied under.

## Novelty

The individual technologies are well known. What is new here is how they are combined: **a decision can be followed from the official guideline, through the rule and the document, to the reason the student reads, and then to a tamper-evident record.** We describe what this project does, and do not claim that no other system has any single part of it.

### 1. Guidelines become versioned, traceable rules
The five schemes are stored as 17 dated rule versions. Each one records the Ministry document and web address it was taken from. An application stays tied to the version it was made under. Officers with the right role can draft a new version, see what changed, try it on a sample profile and publish it, without a code change. The application form is worked out from the same rules.

Code: [`rules-engine`](backend/api/src/rules-engine), [`schemes`](backend/api/src/schemes), [scheme data](backend/api/prisma/scheme_versions_seed_v2.json)

### 2. One reason, worded for two readers
The same reason codes produce both explanations. The student sees the exact rule, the value in the application, the limit and what to do next. The officer sees a "What to look at" list, with each problem under its document. The wording is written in advance in English and Hindi, so an explanation cannot invent a cause.

Code: [`gate-refusal.ts`](backend/api/src/workflow/gate-refusal.ts), [`ApplicationView.tsx`](frontend/ADMIN/src/screens/officer/ApplicationView.tsx)

### 3. Name matching that understands Indian names
Most matching counts how many letters or words agree. Here the student's **own name** decides, because relatives share the father's name and the surname. It handles word order, initials, short forms, spellings that sound the same, and names written in Devanagari. A doubtful name goes to an officer and never causes a rejection.

On made-up test names, the earlier word-overlap check passed 33 of 60 different people. The new rules passed 0 of 40 in the set kept aside for scoring. [Full results and caveats](#results-so-far)

Code: [`name-compare.ts`](backend/api/src/documents/name-compare.ts)

### 4. Documents are checked as one story
Besides comparing each document with the application, the system compares the documents with each other. It looks for marks that do not add up, the same marksheet used twice, exams too close together, an unlikely age at the 10th, and names that fit the student but contradict each other. These checks across documents never reject anyone; they send the application to an officer.

Code: [`document-cross-checks.ts`](backend/api/src/documents/document-cross-checks.ts), [`document-names.ts`](backend/api/src/documents/document-names.ts)

### 5. A correction loop instead of a dead end
A poor photo gets a request for a clearer copy, with the cause (blur, glare, too dark, an edge cut off), and only when a detail could not be read. An officer can return an application with itemised problems, and the student fixes only those items.

Code: [`photo-quality.ts`](backend/api/src/documents/photo-quality.ts), [`deficiencies`](backend/api/src/deficiencies)

### 6. AI reads, rules check, people decide
OCR runs locally on documents, with no internet access. Each value has a confidence score, and uncertain ones go to an officer. We also tested small local language models for writing summaries and judging unclear cases. They made mistakes, and a planted note in a document ("already verified") could talk them round. So no language model runs in the portals, and the [test results](backend/ml/tests/understanding/README.md) are published here.

Code: [`backend/ml`](backend/ml)

### 7. Records that show tampering
Every audited change joins a hash chain, so changing one old record breaks the chain and a check finds it. The application's own database account cannot change these records. Someone with full control of the database could still rebuild the whole chain; keeping a copy of its latest hash elsewhere would close that gap, and is not built yet. Refused access attempts have their own chain. A sanction order carries a QR code with its content hash, so a changed order can be detected.

Code: [`audit`](backend/api/src/audit), [`sanction-order.pdf.ts`](backend/api/src/post-selection/sanction-order.pdf.ts)

### Compared with a basic online form

| | Basic form with file upload | VIDYASETU |
|---|---|---|
| Rules | fixed in the code | dated versions with their official source |
| Refusal | a status | the rule, the value, the limit and the next step |
| Names | letters or words compared | the student's own name decides |
| Documents | checked one at a time | also checked against each other |
| Poor photo | found late, by an officer | the student is asked for a new copy |
| History | an edit leaves no trace | changing one record breaks a hash chain |

## What it does

### For students
- Check which schemes fit before registering.
- Register, give consent for each purpose, and apply in four steps, in English or Hindi.
- Upload documents and see what each one is and what was read from it.
- Get exact reasons, correct the problem and send the application again.
- Track progress, see the result and payments, renew each year, and raise a grievance.
- Download their own data, or ask for a correction.

### For officers
- **Review** at institute, district, state and ministry level. Each officer sees only their own area.
- **Compare** the scan with the values read from it, guided by "What to look at".
- **Select** by merit and reserved seats. A committee can review the list, and students can object before it is final.
- **Pay:** sanction orders, instalments and results, through a mock PFMS.
- **Investigate** shared bank accounts, repeated certificate numbers, duplicate files, look-alike identities and sudden surges from one institution. A serious flag holds the application until someone reviews it.
- **Report** on progress, delays, schemes, payments and fairness (who applied and who was selected, by category, gender, disability and district). Counts below 5 are hidden to protect privacy.

### Schemes

| Scheme | Rule versions |
|---|---|
| Pre-Matric | 5 |
| Post-Matric | 2 |
| Top Class | 3 |
| National Fellowship (NFST) | 5 |
| National Overseas Scholarship (NOS) | 2 |

## How it works

### An application's path

```mermaid
flowchart TD
    A[Student applies and uploads documents] --> C[OCR reads type and values]
    C -. detail not readable: clearer copy requested .-> A
    C --> D[Rules and document checks]
    D -- Clearly fails a rule --> R[Returned with exact reasons]
    R --> A
    D -- Passes, or unclear --> E[Institute officer]
    E --> F[District officer] --> G[State officer] --> H[Ministry]
    E -. problem found .-> R
    H --> I[Selection and committee review]
    I --> J[Final list] --> K[Sanction order] --> L[Payments] --> M[Yearly renewal]
```

A request for a clearer copy does not hold the application. District and state officers can also return an application for correction, and every review stage has a due date.

### System

```mermaid
flowchart LR
    S[Student portal] --> API
    O[Officer portal] --> API
    API[NestJS API] --> PG[(Postgres)]
    API --> RD[(Redis queues)]
    API --> MN[(MinIO documents)]
    API --> ML[FastAPI document reader<br/>no internet access]
    API -. mock .-> EX[PFMS, DigiLocker, Aadhaar, NSP]
```

### Security and privacy
- **Access:** every API route needs an explicit role, and Postgres row-level security limits students to their own records and officers to their area.
- **Personal data:** sensitive identifiers are encrypted with AES-256-GCM and masked on screen.
- **Consent:** recorded for each purpose and notice version. An application cannot be submitted without it.
- **Deletion:** the application's database account cannot delete rows from any table.

Details: [SECURITY_REVIEW.md](backend/docs/SECURITY_REVIEW.md) and [PRIVACY.md](backend/docs/PRIVACY.md).

## Technology

| Part | Built with |
|---|---|
| Portals | React 19, TypeScript, Vite |
| API | NestJS 11, TypeScript, Prisma, Node.js 22 |
| Document reading | FastAPI, PaddleOCR (English), Tesseract (Hindi, Marathi and fallback), OpenCV |
| Data | PostgreSQL 16, Redis 7, MinIO |
| Running it | Docker Compose |

### Folders

| Folder | What is in it |
|---|---|
| `backend/api` | the API, database schema and scheme rules |
| `backend/ml` | the document reader and its tests |
| `backend/docs` | demo guide, limits, security and privacy |
| `backend/scripts` | demo build, backup, restore and blind test |
| `frontend/STUDENT` | student portal, port 5173 |
| `frontend/ADMIN` | officer portal, port 5174 |
| `frontend/tests` | browser tests for both portals |
| `demo_docs` | made-up documents for trying the upload by hand |

## Run it

You need Docker, Node.js 22 and pnpm.

**1. Backend**, in `backend/`:

```bash
cp .env.example .env
docker compose up -d --build
```

The API is at http://localhost:3000, with Swagger at http://localhost:3000/docs.

**2. Demo data:** follow [backend/docs/DEMO.md](backend/docs/DEMO.md). It loads made-up students and applications, and has a walkthrough of both portals. Demo passwords are kept outside the repository.

**3. Portals**, in `frontend/STUDENT` and again in `frontend/ADMIN`:

```bash
cp .env.example .env
pnpm install --frozen-lockfile
pnpm dev
```

**Mock or real document reading.** `ML_MODE=mock`, the default, uses prepared values for the demo documents. `ML_MODE=real` in `backend/.env` reads the actual image.

## Tests

| What | How |
|---|---|
| API: types, lint, unit, end-to-end | see [backend/README.md](backend/README.md) |
| Access control: every route for every role | part of `npm run test:e2e` in `backend/api` |
| Document reader | `npm run test:ml` in `backend/api` |
| Portals: types and build | `pnpm typecheck` and `pnpm build` in each portal |
| Both portals in a real browser, with accessibility checks | see [frontend/tests/README.md](frontend/tests/README.md); needs a disposable copy of the demo |

## Results so far

**Name matching, on made-up names**

| | Earlier check, 200 cases | New rules, 133 cases kept aside for scoring |
|---|---|---|
| Different people passed as the same | 33 of 60 | 0 of 40 |
| Exactly right answer | not counted | 127 of 133 |

The same author wrote the names and the rules, so expect lower scores on real names.

**Document reading**

- On 47 sample documents left out of tuning and read for the first time, 38 of 71 details were right (54%). Marksheets were weakest, with 23 of 53; the other types got 15 of 18. These were the harder samples: hard to read, missing the main value, or not in English.
- On the samples used for tuning the score is much higher, but that says little about new documents, so we do not quote it as accuracy.
- Real phone photos have not been measured yet. A [blind test](backend/ml/README.md#blind-test-accuracy-on-documents-the-reader-has-never-seen) is ready for new documents.

## Limits

- **Reading:** handwriting and Indian scripts other than Devanagari are not supported. An officer always checks Hindi and Marathi pages.
- **Hindi text:** machine-drafted, and not yet checked by a fluent reader.
- **Outside services:** PFMS, DigiLocker, Aadhaar and NSP are mocks.
- **Rules and deadlines:** the scheme rules still need checking against the official guidelines by someone who knows them, and the review deadlines are placeholders.
- **Consent texts:** not yet reviewed by a lawyer.
- **Fraud scores:** not calibrated on real cases.

The full list is in [KNOWN_LIMITATIONS.md](backend/docs/KNOWN_LIMITATIONS.md).

## What comes next

1. Measure reading on new, real documents, with consent.
2. Improve marksheets and blurred photos, which are the weakest areas.
3. Have the Hindi text, the scheme rules and the consent texts reviewed.
4. Run a small pilot with one scholarship office.

---

Not in this repository, on purpose: real scanned documents, local credentials and database dumps.
