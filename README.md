# VIDYASETU (prototype)

A prototype scholarship and fellowship management platform for Scheduled Tribe students, built for the Smart India Hackathon 2026. It is not an official government portal. All people in the demo are made up.

## What it does

**For students**
- Register, give consent, see which schemes fit, and apply in four steps, in English or Hindi.
- Upload documents. A poor photo gets a retake request, and each document says what it is and what was read from it.
- If something is wrong, see the exact rule, both values and what to do next, then correct it and send it again.
- Follow the application, see the result and payments, renew, and raise a grievance.

**For officers**
- Check applications at institute, district, state and ministry level, with the scan beside the values read from it.
- A "What to look at" list puts every problem found under its document.
- Selection lists with committee review, sanctions, payments (to a mock PFMS), renewals, grievances, fraud holds, reports and the audit log.
- Edit scheme rules and compare versions before they are used.

**Schemes:** Pre-Matric, Post-Matric, Top Class, National Fellowship (NFST) and National Overseas Scholarship (NOS).

## How decisions are made

- Written rules check eligibility and compare documents, and every result comes with its reason. The name comparison allows for the usual spelling differences.
- Officers decide unclear cases.
- No language model runs in the portals. Local models were tested for the officer's summary and for opinions on unclear cases, and were not good enough. The results are in [backend/ml/tests/understanding/README.md](backend/ml/tests/understanding/README.md).
- Documents are read by an OCR service with no internet access. `ML_MODE=mock`, the default, uses prepared values for the demo documents; `ML_MODE=real` reads the actual image.

## Folders

| Folder | What is in it |
|---|---|
| `backend/` | NestJS API, FastAPI ML service, Postgres, Redis and MinIO, run with Docker |
| `frontend/STUDENT` | applicant portal (React + Vite, port 5173) |
| `frontend/ADMIN` | officer portal (React + Vite, port 5174) |
| `frontend/tests` | browser tests for both portals |
| `demo_docs/` | made-up documents for trying the upload by hand |

## Run

Needs Docker, Node.js 22 and pnpm.

1. **Backend:** in `backend/`, copy `.env.example` to `.env`, then run `docker compose up -d --build`. The API is at http://localhost:3000 (Swagger at `/docs`).
2. **Demo data:** follow [backend/docs/DEMO.md](backend/docs/DEMO.md). It also has the click-path through both portals. Demo passwords are kept outside the repository.
3. **Portals:** in `frontend/STUDENT` and in `frontend/ADMIN`, copy `.env.example` to `.env`, then run `pnpm install --frozen-lockfile` and `pnpm dev`.

## Tests

- **Backend:** type check, lint, unit, end-to-end, access-control and ML tests. See [backend/README.md](backend/README.md).
- **Portals:** `pnpm typecheck` and `pnpm build` in each one. The browser tests need a disposable copy of the demo: see [frontend/tests/README.md](frontend/tests/README.md).

## How well documents are read

There is no accuracy figure for unseen real documents yet. The reading rules were tuned on the sample documents, so scores on those say little about new ones. A blind test for new documents is ready: see "Blind test" in [backend/ml/README.md](backend/ml/README.md).

## Limits

- The Hindi text is machine-drafted and has not been checked by a fluent reader.
- Payments go to a mock PFMS; no money moves.
- The full list is in [backend/docs/KNOWN_LIMITATIONS.md](backend/docs/KNOWN_LIMITATIONS.md). Security and privacy: [SECURITY_REVIEW.md](backend/docs/SECURITY_REVIEW.md) and [PRIVACY.md](backend/docs/PRIVACY.md).

Deliberately not in this repository: real scanned documents, local credentials and database dumps.
