"""
Blind accuracy test: documents the reader has never seen, scored once.

tests/sample_eval.py measures the documents the reading rules were tuned on, so
its result says little about new documents. This one is for new documents only:

    prepare  lists the files in <blind>/<DOCUMENT_TYPE>/ in values.csv, one row
             per detail, for a person to fill in from the document itself
    check    every row filled in, and no document already used for tuning
    run      check, lock the values, read every document, write the result

The first run is the blind one: values.csv, the files and the reader's code are
hashed into locked.json before anything is read. Later runs are labelled as
repeats, and say whether the values or the files were changed since.

Runs in the ml container; scripts/blind-test.ps1 has the docker command. The
folder is git-ignored: documents, values and results stay on this computer.
"""

import argparse
import base64
import csv
import hashlib
import json
import os
import random
import re
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timezone
from math import sqrt
from multiprocessing import get_context
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, ".."), HERE]

from sample_eval import _norm, _num, _percentage, field_ok  # noqa: E402

DATE = "YYYY-MM-DD or DD/MM/YYYY"
NUMBER = "digits only"
AS_PRINTED = "as printed"
# The details scored per type. An admission letter is scored on its type alone.
FIELDS: Dict[str, Dict[str, str]] = {
    "INCOME_CERTIFICATE": {
        "applicant_name": AS_PRINTED,
        "family_income_annual": "rupees a year, " + NUMBER,
        "certificate_number": AS_PRINTED,
        "issued_date": DATE,
    },
    "CASTE_CERTIFICATE": {
        "applicant_name": AS_PRINTED,
        "category": "ST, SC or OBC",
        "caste_cert_number": AS_PRINTED,
        "issued_date": DATE,
    },
    "MARKSHEET": {
        "candidate_name": AS_PRINTED,
        "roll_number": AS_PRINTED,
        "marks_obtained": "the printed total, " + NUMBER,
        "total_marks": "the printed maximum, " + NUMBER,
        "percentage": "printed, or worked out from the two totals",
        "passing_year": "4 digits",
    },
    "BONAFIDE": {
        "student_name": AS_PRINTED,
        "institution_name": AS_PRINTED,
        "academic_year": "for example 2025-26",
        "issued_date": DATE,
    },
    "BANK_PASSBOOK": {
        "account_holder_name": AS_PRINTED,
        "account_number": AS_PRINTED,
        "ifsc_code": AS_PRINTED,
        "bank_name": AS_PRINTED,
    },
    "DISABILITY_CERT": {
        "applicant_name": AS_PRINTED,
        "disability_percentage": NUMBER,
        "certificate_number": AS_PRINTED,
    },
    "FEE_RECEIPT": {
        "student_name": AS_PRINTED,
        "receipt_number": AS_PRINTED,
        "amount_paid": NUMBER,
        "payment_date": DATE,
    },
    "OFFER_LETTER": {},
}
NUMERIC = {
    "family_income_annual",
    "marks_obtained",
    "total_marks",
    "percentage",
    "passing_year",
    "disability_percentage",
    "amount_paid",
}
NOT_PRINTED = "-"
UPLOADABLE = (".jpg", ".jpeg", ".png", ".webp", ".pdf")  # what the portal accepts
COLUMNS = ["document_type", "file", "field", "correct_value", "how_to_write_it"]
SURE = 0.85  # the api's review threshold: at or above it a value looks certain
SAME_PAGE = 20  # of 256 bits; see fingerprint()

Row = Dict[str, str]


# ------------------------------------------------------------------ files


def documents(blind: str) -> Tuple[List[Tuple[str, str]], List[str]]:
    """(type, file) of every document, and the files that cannot be used."""
    found, unusable = [], []
    for kind in FIELDS:
        folder = os.path.join(blind, kind)
        os.makedirs(folder, exist_ok=True)
        for name in sorted(os.listdir(folder)):
            if name.startswith("."):
                continue
            if name.lower().endswith(UPLOADABLE):
                found.append((kind, name))
            else:
                unusable.append(f"{kind}/{name}")
    return found, unusable


def load(path: str) -> Tuple[np.ndarray, bytes]:
    from app.utils.image import decode_base64_image_with_bytes

    with open(path, "rb") as f:
        return decode_base64_image_with_bytes(base64.b64encode(f.read()).decode())


def digest(path: str) -> str:
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def fingerprint(image: np.ndarray) -> np.ndarray:
    """256 bits that survive resizing and re-compressing the same picture."""
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    small = cv2.resize(gray, (17, 16), interpolation=cv2.INTER_AREA).astype(int)
    return (small[:, 1:] > small[:, :-1]).ravel()


def fingerprints(paths: List[str]) -> List[Tuple[str, str, Optional[np.ndarray]]]:
    out = []
    for path in paths:
        try:
            print_ = fingerprint(load(path)[0])
        except Exception:  # an unreadable file is still compared by its bytes
            print_ = None
        out.append((path, digest(path), print_))
    return out


def already_used(blind: str, samples: str, docs: List[Tuple[str, str]]) -> List[str]:
    """Blind documents that are in the tuning samples, or in the test twice."""
    known = []
    for root, dirs, names in os.walk(samples):
        # The test folder itself is inside the samples folder: never "used before".
        dirs[:] = [d for d in dirs if not d.startswith("BLIND")]
        known += [
            os.path.join(root, n) for n in names if n.lower().endswith(UPLOADABLE)
        ]
    seen = fingerprints(sorted(known))
    problems = []
    for path, sha, bits in fingerprints([os.path.join(blind, k, n) for k, n in docs]):
        for other, other_sha, other_bits in seen:
            alike = (
                bits is not None
                and other_bits is not None
                and int((bits != other_bits).sum()) <= SAME_PAGE
            )
            if sha == other_sha or alike:
                problems.append(
                    f"{os.path.relpath(path, blind)} is the same picture as {os.path.relpath(other, samples if other in known else blind)}"
                )
                break
        seen.append((path, sha, bits))
    return problems


# ------------------------------------------------------------------ values.csv


def read_rows(blind: str) -> List[Row]:
    path = os.path.join(blind, "values.csv")
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8-sig", newline="") as f:
        return [
            {k: (v or "").strip() for k, v in row.items() if k} for row in csv.DictReader(f)
        ]


def prepare(blind: str) -> int:
    docs, unusable = documents(blind)
    kept = {(r["document_type"], r["file"], r["field"]): r for r in read_rows(blind)}
    rows = []
    for kind, name in docs:
        for field, how in FIELDS[kind].items():
            old = kept.get((kind, name, field), {})
            rows.append([kind, name, field, old.get("correct_value", ""), how])
    # utf-8-sig: Excel then shows Hindi text correctly.
    with open(
        os.path.join(blind, "values.csv"), "w", encoding="utf-8-sig", newline=""
    ) as f:
        csv.writer(f).writerows([COLUMNS] + rows)
    print(f"{len(docs)} documents, {len(rows)} details in values.csv.")
    for kind in FIELDS:
        n = sum(k == kind for k, _ in docs)
        print(f"  {kind:<20}{n:>4}")
    for name in unusable:
        print(f"NOT USED: {name}: the portal takes {', '.join(UPLOADABLE)} only.")
    blank = sum(not r[3] for r in rows)
    print(f"{blank} details still to fill in. Write {NOT_PRINTED} if it is not printed.")
    return 0


def iso_date(value: str) -> Optional[str]:
    """Day before month, as printed in India; Excel saves dates that way there too."""
    for form in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(value, form).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return None


def value_problem(field: str, value: str) -> Optional[str]:
    if not value:
        return f"empty (write {NOT_PRINTED} if it is not printed)"
    if value == NOT_PRINTED:
        return None
    if re.fullmatch(r"\d(\.\d+)?E\+\d+", value, re.I):
        return "Excel shortened this number; set the column to Text and type it again"
    if field in NUMERIC and not re.fullmatch(r"[\d,]+(\.\d+)?", value):
        return "should be a number"
    if field.endswith("date") and not iso_date(value):
        return "should be a date such as 2025-07-31 or 31/07/2025"
    return None


def problems_in(blind: str, samples: str) -> List[str]:
    docs, _ = documents(blind)
    if not docs:
        return ["No documents yet. Put them in the folders named after their type."]
    rows = {(r["document_type"], r["file"], r["field"]): r for r in read_rows(blind)}
    problems = []
    for kind, name in docs:
        for field in FIELDS[kind]:
            row = rows.pop((kind, name, field), None)
            wrong = (
                value_problem(field, row["correct_value"])
                if row
                else "not in values.csv; run prepare again"
            )
            if wrong:
                problems.append(f"{kind}/{name}, {field}: {wrong}")
    problems += [
        f"values.csv lists {k}/{n}, which is not in the folder; run prepare again"
        for k, n in sorted({(k, n) for k, n, _ in rows})
    ]
    return problems + already_used(blind, samples, docs)


def check(blind: str, samples: str) -> int:
    problems = problems_in(blind, samples)
    for p in problems:
        print("- " + p)
    print(f"{len(problems)} problems." if problems else "Ready to run.")
    return 1 if problems else 0


# ------------------------------------------------------------------ reading


def reading(field: str, values: Dict[str, Any]) -> Any:
    """What the reader gave for a detail; stops the test if it has no such field."""
    if field == "percentage":  # as the api: printed, or from the two totals
        return _percentage(values)
    if field in ("account_number", "ifsc_code"):  # read as one "IFSC:account"
        ifsc, _, account = str(values["bank_account"] or "").rpartition(":")
        return (account if field == "account_number" else ifsc) or None
    return values[field]


def right(field: str, expected: str, values: Dict[str, Any]) -> bool:
    """sample_eval.field_ok, plus the types it does not cover."""
    got = reading(field, values)
    if field == "account_holder_name":
        return field_ok("applicant_name", expected, {"applicant_name": got})
    if field == "bank_name":
        return field_ok("institution_name", expected, {"institution_name": got})
    if field in ("amount_paid", "disability_percentage"):
        return got is not None and _num(got) == _num(expected)
    if field in ("account_number", "ifsc_code"):  # payments: no look-alikes allowed
        return got is not None and _norm(got).replace(" ", "") == _norm(
            expected
        ).replace(" ", "")
    if field in NUMERIC:
        return field_ok(field, _num(expected), values)
    return field_ok(field, expected, values)


def quiet() -> None:
    """The OCR engine reports its start-up on the terminal in every worker."""
    nowhere = os.open(os.devnull, os.O_WRONLY)
    os.dup2(nowhere, 1)
    os.dup2(nowhere, 2)


def read_one(job: Tuple[str, str, str, Dict[str, str]]) -> Dict[str, Any]:
    from app.services.classify_service import classify_document
    from app.services.extract_service import extract_document_fields

    blind, kind, name, expected = job
    out: Dict[str, Any] = {"type": kind, "file": name, "details": []}
    values: Dict[str, Any] = {}
    confidence: Dict[str, float] = {}
    t0 = time.perf_counter()
    try:
        image, raw = load(os.path.join(blind, kind, name))
        out["read_as"] = classify_document(image, raw)["value"]
        answer = extract_document_fields(image, raw, document_type=kind)
        values, confidence = answer["value"], answer["confidence"]
    except Exception as exc:  # counts as not read, it does not stop the test
        out["read_as"], out["error"] = None, type(exc).__name__
    out["seconds"] = round(time.perf_counter() - t0, 1)
    for field, want in expected.items():
        got = None if out.get("error") else reading(field, values)
        blank = got in (None, "", [])
        if want == NOT_PRINTED:
            result = "correctly blank" if blank else "invented"
        elif blank:
            result = "blank"
        else:
            result = "right" if right(field, want, values) else "wrong"
        source = "bank_account" if field in ("account_number", "ifsc_code") else field
        sure = float(confidence.get(source) or 0.0)
        out["details"].append(
            {"field": field, "correct": want, "read": got, "confidence": sure, "result": result}
        )
    return out


# ------------------------------------------------------------------ result


def likely_range(per_doc: List[Tuple[int, int]]) -> Tuple[float, float]:
    """
    95% range for the share of details read right. Details of one document are
    right or wrong together, so whole documents are resampled; the Wilson range
    keeps a small perfect score from claiming certainty.
    """
    n = sum(t for _, t in per_doc)
    if not n:
        return 0.0, 1.0
    p, z = sum(o for o, _ in per_doc) / n, 1.96
    mid = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    rng, shares = random.Random(7), []
    for _ in range(2000):
        pick = [rng.choice(per_doc) for _ in per_doc]
        total = sum(t for _, t in pick)
        if total:
            shares.append(sum(o for o, _ in pick) / total)
    shares.sort()
    return (
        min(mid - half, shares[int(0.025 * len(shares))]),
        max(mid + half, shares[int(0.975 * len(shares)) - 1]),
    )


def report(results: List[Dict[str, Any]], heading: List[str]) -> str:
    def line(label: str, docs: List[Dict[str, Any]]) -> str:
        per_doc = [
            (
                sum(d["result"] == "right" for d in r["details"]),
                sum(d["correct"] != NOT_PRINTED for d in r["details"]),
            )
            for r in docs
        ]
        per_doc = [x for x in per_doc if x[1]]
        ok, n = sum(o for o, _ in per_doc), sum(t for _, t in per_doc)
        typed = f"{sum(r['read_as'] == r['type'] for r in docs)}/{len(docs)}"
        if not n:
            return f"{label:<20}{len(docs):>6}{typed:>9}{'-':>12}"
        lo, hi = likely_range(per_doc)
        return f"{label:<20}{len(docs):>6}{typed:>9}{f'{ok}/{n}':>12}{ok / n:>7.0%}   {lo:.0%} to {hi:.0%}"

    details = [d for r in results for d in r["details"]]
    count = {
        k: sum(d["result"] == k for d in details)
        for k in ("right", "blank", "wrong", "correctly blank", "invented")
    }
    sure = [d for d in details if d["confidence"] >= SURE and d["read"] not in (None, "")]
    sure_bad = [d for d in sure if d["result"] in ("wrong", "invented")]
    out = heading + [
        "",
        f"{'':<20}{'docs':>6}{'type ok':>9}{'details ok':>12}{'':>7}   likely range on similar documents",
        line("ALL", results),
    ]
    for kind in FIELDS:
        docs = [r for r in results if r["type"] == kind]
        if docs:
            out.append(line(kind, docs))
    out += ["", "By detail:"]
    for kind, fields in FIELDS.items():
        for field in fields:
            asked = [
                d
                for r in results
                if r["type"] == kind
                for d in r["details"]
                if d["field"] == field and d["correct"] != NOT_PRINTED
            ]
            if asked:
                ok = sum(d["result"] == "right" for d in asked)
                out.append(f"  {kind + ' ' + field:<44}{ok}/{len(asked)}")
    errors = [r for r in results if r.get("error")]
    out += [
        "",
        f"Not right: {count['blank']} left blank, {count['wrong']} wrong.",
        f"Not printed on the document: {count['correctly blank']} correctly left blank, {count['invented']} given a value anyway.",
        f"Values that looked certain ({SURE} or more): {len(sure)}, of which {len(sure_bad)} were wrong.",
        f"Documents that could not be opened or read: {len(errors)}.",
        "Names count as right with small spelling differences; amounts, dates and account numbers must match exactly.",
    ]
    if len(results) < 30:
        out.append(f"Only {len(results)} documents: treat this as a first impression, not a measurement.")
    return "\n".join(out)


def state(blind: str, docs: List[Tuple[str, str]]) -> Dict[str, Any]:
    code = hashlib.sha256()
    app = os.path.join(HERE, "..", "app")
    for root, dirs, names in os.walk(app):
        dirs.sort()
        for n in sorted(names):
            if n.endswith(".py"):
                code.update(digest(os.path.join(root, n)).encode())
    return {
        "values": digest(os.path.join(blind, "values.csv")),
        "files": {f"{k}/{n}": digest(os.path.join(blind, k, n)) for k, n in docs},
        "reader": code.hexdigest(),
    }


def run(blind: str, samples: str, workers: int) -> int:
    if check(blind, samples):
        return 1
    docs, _ = documents(blind)
    now = datetime.now(timezone.utc)
    current = state(blind, docs)
    lock = os.path.join(blind, "locked.json")
    if not os.path.exists(lock):
        # Before anything is read: this run is the blind one even if it is stopped.
        with open(lock, "w", encoding="utf-8") as f:
            json.dump({"locked_at": now.isoformat(timespec="seconds"), **current}, f, indent=1)
        heading = ["BLIND RUN: the first reading of these documents."]
    else:
        with open(lock, encoding="utf-8") as f:
            first = json.load(f)
        heading = [f"REPEAT RUN, not blind: the first reading started {first['locked_at']}."]
        for key, text in (
            ("values", "The correct values were changed since then."),
            ("files", "The documents were changed since then."),
            ("reader", "The reader was changed since then."),
        ):
            if first[key] != current[key]:
                heading.append(text)
    expected: Dict[Tuple[str, str], Dict[str, str]] = {d: {} for d in docs}
    for r in read_rows(blind):
        value = r["correct_value"]
        if r["field"].endswith("date"):
            value = iso_date(value) or value
        expected[(r["document_type"], r["file"])][r["field"]] = value
    jobs = [(blind, k, n, expected[(k, n)]) for k, n in docs]
    print(f"Reading {len(jobs)} documents. This takes up to about 30 seconds each.")
    with ProcessPoolExecutor(
        workers, mp_context=get_context("spawn"), initializer=quiet
    ) as pool:
        results = list(pool.map(read_one, jobs))
    text = report(results, heading + [now.strftime("%Y-%m-%d %H:%M UTC")])
    folder = os.path.join(blind, "results", now.strftime("%Y%m%d-%H%M%S"))
    os.makedirs(folder)
    with open(os.path.join(folder, "summary.txt"), "w", encoding="utf-8") as f:
        f.write(text + "\n")
    with open(os.path.join(folder, "details.json"), "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=1, default=str)
    print("\n" + text)  # counts only; the values stay in details.json
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("step", choices=("prepare", "check", "run"))
    ap.add_argument("--blind", default="/blind")
    ap.add_argument("--samples", default="/samples", help="documents already used for tuning")
    ap.add_argument("--workers", type=int, default=3, help="about 2 GB of memory each")
    a = ap.parse_args()
    if a.step == "prepare":
        sys.exit(prepare(a.blind))
    if a.step == "check":
        sys.exit(check(a.blind, a.samples))
    sys.exit(run(a.blind, a.samples, a.workers))
