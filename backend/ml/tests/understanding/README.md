# Understanding cases

`cases.csv` has 300 made-up cases with the correct answer and the reason. It
tests whether a rule or a language model understands what a document says about
a student. Nobody in it is real. It opens in Excel.

| group | cases | what it tests |
|---|---|---|
| name | 110 | missing middle names, word order, initials, short forms, spellings |
| family | 50 | a father's, mother's, sibling's or stranger's name |
| hindi | 40 | the same questions with the name in Devanagari |
| marks | 35 | sums, percentages, misread marks, wrong entries |
| dates | 35 | validity, academic years, birth dates, impossible dates |
| whole | 30 | several facts or documents weighed together |

## Answers

| names (`name`, `family`, `hindi`) | everything else | what should happen |
|---|---|---|
| `same` | `ok` | passes |
| `probably_same` | | passes if the student's own first name is written out; if it is only an initial, or misspelt, an officer decides |
| `unclear` | `unclear` | an officer decides |
| `different` | `problem` | an officer decides, with the reason shown |

A name that differs only by a missing middle name is `same`. Two different
middle names are `unclear`. In the date cases, today is 28/12/2026.

## Rules for using it

- `set` = `practice` (100 cases): use these to write instructions and examples.
- `set` = `final` (200 cases): only for the score. Never put them in
  instructions, examples or training, and do not tune against them.
- Never show a model the `expected` or `why` columns.
- Report these separately, never as one accuracy figure:
  - **wrong passes**: `different` or `problem` answered `same`, `probably_same`
    or `ok`. This is the most serious mistake.
  - **wrong refusals**: `same`, `probably_same` or `ok` answered `different` or
    `problem`.
  - **sent to an officer without need**: `same` or `ok` answered `unclear`.
- The cases are invented, so a good score here does not show how well real
  documents are read. That is what the blind test in `ml/README.md` is for.

## Scores

### Name rules (`api/src/documents/name-compare.ts`), 2026-12-28

| name cases | old check, all 200 | new rules, `practice` (67) | new rules, `final` (133) |
|---|---|---|---|
| different people passed | 33 of 60 | 0 of 20 | 0 of 40 |
| `unclear` passed | not counted | 0 of 11 | 0 of 24 |
| `same` sent to an officer | not counted | 0 of 19 | 0 of 39 |
| `probably_same` sent to an officer | not counted | 2 of 17 | 9 of 30 |
| exact answer right | | 66 | 127 |

The old check (word overlap, pass at 0.8 or more) failed 28 of 105 `same` or
`probably_same` names, 25 of them in Devanagari.

The same author wrote the cases and the rules, so expect lower scores on real
names. The `final` names have now been used once to score the rules. The rules
were not changed to fit the misses: for example, "Sach1n" (a digit read inside
the student's own name) still goes to an officer.

### Documents compared with each other (`api/src/documents/document-names.ts`), 2026-12-29

Each case as two documents, one carrying each name. The old check is
`judge_name_pair` in `app/services/consistency_service.py`.

| 200 name cases | old check | new check, `practice` (67) | new check, `final` (133) |
|---|---|---|---|
| different people called the same | 0 of 60 | 0 of 20 | 0 of 40 |
| different people left as uncertain | 10 of 60 | 0 of 20 | 0 of 40 |
| `unclear` called the same | 0 of 35 | 0 of 11 | 0 of 24 |
| `same` called different | 25 of 58 | 0 of 19 | 0 of 39 |
| `probably_same` called different | 15 of 47 | 0 of 17 | 1 of 30 |

The practice cases were used while writing it; the `final` cases were scored
once, after it was finished. One `unclear` case there is called different. Neither
miss was tuned away.

### Language models, `practice` cases only, 2026-12-28

Thinking mode off, one set of written instructions, made by the author of the
cases:

| | qwen3.5:4b | gemma4:e2b-it-qat |
|---|---|---|
| names: different people passed | 0 of 20 | 0 of 20 |
| names: genuine names refused | 2 of 36 | 13 of 36 |
| marks, dates, whole: exactly right | 28 of 33 | 21 of 33 |

The `final` cases have not been used with any model.

### A model writing the officer's summary (qwen3.5:4b), 2026-12-29: not used

The model joined our own findings about an application into a short note, and
code checked each note before showing it. On 40 made-up applications, fixed
before the model saw one and scored once by their author:

| result | applications |
|---|---|
| right | 35 |
| shown with a wrong statement | 2 |
| shown with a finding lost | 2 |
| wrong, and stopped by the check | 1 |

The check stopped new numbers, names, suggested decisions and left-out findings,
but no invented cause ("the scan was blurred") and no reversed meaning ("above"
for "below"). So the officer's list "What to look at" is put together by code
from the same reasons (`frontend/ADMIN/src/screens/officer/ApplicationView.tsx`),
and no model runs in the portals.
