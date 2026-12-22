"""
Layout-aware reading of the papers no eligibility rule depends on: bank
passbook, disability certificate, admission / offer letter. Same toolkit as
layout_extract (rows, labels, names); extract_service merges these readings
over its line-by-line patterns, which stay as the fallback.

A function returns only the fields it is responsible for. A field present with
None means "looked for and not found": the fallback is then not believed
either, because on these layouts it mistakes a label or a sentence for a name.
"""

import re
from typing import Callable, Dict, List, Optional, Tuple

from rapidfuzz import fuzz

from app.services.layout_extract import (
    _INSTITUTION_WORDS,
    _TITLE_RUN,
    UNCONFIRMED,
    Confs,
    Layout,
    Values,
    _conf,
    best,
    best_name,
    certificate_number,
    name_from_labels,
    name_from_sentence,
    parse_name,
    words_amounts,
)

Cand = Tuple[float, object, float]

# ------------------------------------------------------------------ bank passbook

# IFSC prefix -> bank: the code names the bank even when the logo is unreadable.
BANKS = {
    "SBIN": "STATE BANK OF INDIA",
    "PUNB": "PUNJAB NATIONAL BANK",
    "BARB": "BANK OF BARODA",
    "CNRB": "CANARA BANK",
    "UBIN": "UNION BANK OF INDIA",
    "BKID": "BANK OF INDIA",
    "IDIB": "INDIAN BANK",
    "CBIN": "CENTRAL BANK OF INDIA",
    "IOBA": "INDIAN OVERSEAS BANK",
    "UCBA": "UCO BANK",
    "MAHB": "BANK OF MAHARASHTRA",
    "PSIB": "PUNJAB AND SIND BANK",
    "HDFC": "HDFC BANK",
    "ICIC": "ICICI BANK",
    "UTIB": "AXIS BANK",
    "KKBK": "KOTAK MAHINDRA BANK",
    "YESB": "YES BANK",
    "INDB": "INDUSIND BANK",
    "IDFB": "IDFC FIRST BANK",
    "IBKL": "IDBI BANK",
    "FDRL": "FEDERAL BANK",
    "SIBL": "SOUTH INDIAN BANK",
    "KARB": "KARNATAKA BANK",
    "KVBL": "KARUR VYSYA BANK",
    "TMBL": "TAMILNAD MERCANTILE BANK",
    "CIUB": "CITY UNION BANK",
    "JAKA": "JAMMU AND KASHMIR BANK",
    "BDBL": "BANDHAN BANK",
    "AUBL": "AU SMALL FINANCE BANK",
    "IPOS": "INDIA POST PAYMENTS BANK",
}
_TO_LETTER = str.maketrans("01586", "OISBG")
_TO_DIGIT = str.maketrans("OoQDIlSBZ", "000011582")


def parse_ifsc(text: str) -> Optional[Tuple[str, bool]]:
    """(IFSC, known bank) in the text: four letters, a zero, six more. The
    letters and digits OCR swaps are put back where only one kind is possible."""
    for m in re.finditer(r"(?<![A-Za-z0-9])[A-Za-z0-9]{11}(?![A-Za-z0-9])", text):
        token = m.group(0).upper()
        if token[4] not in "0OQD" or sum(c.isdigit() for c in token[5:]) < 3:
            continue
        prefix = token[:4].translate(_TO_LETTER)
        if not prefix.isalpha():
            continue
        branch = token[5:].translate(_TO_DIGIT)
        branch = branch if branch.isdigit() else token[5:].replace("O", "0")
        return f"{prefix}0{branch}", prefix in BANKS
    return None


_ACCOUNT_LABEL = re.compile(
    r"\ba\s*/\s*c\.?\s*(?:no|number|num)|\bacc?t?\w{0,6}\.?\s*(?:no|n0|number|num)\b|खाता\s*(?:सं|क्र|नं)",
    re.I,
)
_OTHER_NUMBER = re.compile(
    r"cust|\bcif\b|mobile|phone|\btel|\bfax|micr|aadh?aar|aachaar|\bkyc\b|nominat|nominee|\breg|\bpin\b|"
    r"\bref|book\s*no|kiosk|\bppo\b|\bpan\b|email|toll|cheque|folio|serial|\bs\.?\s?no|limit|ledger",
    re.I,
)


def _account_number(layout: Layout) -> Tuple[Optional[str], float]:
    cands: List[Cand] = []
    seen: Dict[str, int] = {}
    for ri, row in enumerate(layout.rows):
        for si, seg in enumerate(row.segs):
            for m in re.finditer(r"(?<![\w./])\d(?:[ -]?\d){8,17}(?![\w/])", seg.text):
                number = re.sub(r"\D", "", m.group(0))
                if not 9 <= len(number) <= 18 or len(set(number)) < 3:
                    continue
                seen[number] = seen.get(number, 0) + 1
                # What names the number: the text just before it, else the cell above.
                before = " ".join(s.text for s in row.segs[max(0, si - 1) : si])
                before = (before + " " + seg.text[: m.start()])[-40:]
                above = " ".join(
                    s.text
                    for r in layout.rows[max(0, ri - 1) : ri]
                    for s in r.segs
                    if min(s.x1, seg.x1) - max(s.x0, seg.x0) > 0
                )
                label = list(_ACCOUNT_LABEL.finditer(before))
                other = list(_OTHER_NUMBER.finditer(before))
                if label and (not other or other[-1].start() < label[-1].start()):
                    cands.append((3.0, number, _conf(3.0, seg.conf)))
                elif other:
                    continue
                elif _ACCOUNT_LABEL.search(above) and not _OTHER_NUMBER.search(above):
                    cands.append((2.5, number, _conf(2.5, seg.conf, 0.88)))
                elif m.group(0).isdigit() and len(number) >= 11 and not re.match(r"(?:91[6-9]|1800)", number):
                    cands.append((1.0, number, 0.55))
    # The same number printed twice (passbook and cheque leaf) is surely the account.
    cands = [(s + 0.5 * (seen[str(n)] - 1), n, c) for s, n, c in cands]
    value, conf = best(cands)
    return (str(value) if value is not None else None), conf


def _titled_lines(layout: Layout) -> List[Cand]:
    """A line that starts with a title: "MS ASHA VERMA D-O SHRI RAM VERMA"."""
    cands: List[Cand] = []
    for row in layout.rows:
        for seg in row.segs:
            m = _TITLE_RUN.match(seg.text)
            # "Dr. A.P.J. Abdul Kalam Technical University" is not a candidate.
            if m and seg.conf >= 0.85 and not _INSTITUTION_WORDS.search(row.text):
                name = parse_name(seg.text[m.end() :])
                if name and " " in name:
                    cands.append((1.8, name, _conf(1.8, seg.conf, 0.86)))
    return cands


def passbook(layout: Layout) -> Tuple[Values, Confs]:
    values: Values = {
        "bank_account": None,
        "account_holder_name": None,
        "bank_name": None,
    }
    confs: Confs = {k: 0.0 for k in values}
    account, conf = _account_number(layout)
    ifsc: Optional[Tuple[str, bool]] = None
    ifsc_conf = 0.0
    for row in layout.rows:
        for seg in row.segs:
            found = parse_ifsc(seg.text)
            if found and (ifsc is None or (found[1] and not ifsc[1])):
                ifsc, ifsc_conf = found, seg.conf
    if account:
        if ifsc:
            code = _conf(3.0, ifsc_conf, 0.95 if ifsc[1] else UNCONFIRMED)
            values["bank_account"] = f"{ifsc[0]}:{account}"
            confs["bank_account"] = min(conf, code)
        else:
            values["bank_account"], confs["bank_account"] = account, conf

    text = layout.flat.upper()
    printed = [b for b in BANKS.values() if re.search(rf"\b{re.escape(b)}\b", text)]
    if ifsc and ifsc[1]:
        name = BANKS[ifsc[0][:4]]
        agrees = name in printed
        values["bank_name"] = name
        confs["bank_name"] = 0.95 if agrees else round(min(0.88, ifsc_conf), 2)
    elif printed:
        # "STATE BANK OF INDIA" also contains "BANK OF INDIA": the longest wins.
        values["bank_name"] = max(printed, key=len)
        confs["bank_name"] = 0.9
    else:
        close = [
            (fuzz.partial_ratio(b, r.text.upper()), b)
            for r in layout.rows[: max(6, len(layout.rows) // 3)]
            for b in BANKS.values()
            if len(r.text) >= len(b) - 2 and len(b) >= 10
        ]
        if close and max(close)[0] >= 80:
            values["bank_name"], confs["bank_name"] = max(close)[1], 0.7

    names = name_from_labels(
        layout,
        [
            ("name of account holder", 3.5),
            ("account holder name", 3.5),
            ("account holder", 3.0),
            ("customer name", 3.5),
            ("name(s)", 3.0),
            ("name", 2.0),
        ],
        r"\bbr\b|br\.|branch|bank|nomin|father|mother|husband|guardian|signature|ifsc|address",
        signed_by_officer=False,  # a helpline's "Redress Officer", not a signatory
    ) + _titled_lines(layout)
    values["account_holder_name"], confs["account_holder_name"] = best_name(names)
    return values, confs


# ------------------------------------------------------------------ disability

# The kinds of disability named in the Rights of Persons with Disabilities Act.
_DISABILITIES = [
    (r"multiple\s+disabilit", "Multiple Disabilities"),
    (r"locomotor|orthop(?:a?e)dic|physical\s+(?:impairment|handicap)", "Locomotor Disability"),
    (r"low\s+vision", "Low Vision"),
    (r"blind\s?ness", "Blindness"),
    (r"visual(?:ly)?\s+(?:impair|disab|handicap)", "Visual Impairment"),
    (r"hearing|hard\s+of\s+hearing|deaf", "Hearing Impairment"),
    (r"speech\s+and\s+language", "Speech and Language Disability"),
    (r"mental\s+illness", "Mental Illness"),
    (r"intellectual|mental\s+retardation", "Intellectual Disability"),
    (r"autism", "Autism Spectrum Disorder"),
    (r"cerebral\s+palsy", "Cerebral Palsy"),
    (r"specific\s+learning", "Specific Learning Disability"),
    (r"leprosy", "Leprosy Cured"),
    (r"dwarfism", "Dwarfism"),
    (r"muscular\s+dystrophy", "Muscular Dystrophy"),
    (r"acid\s+attack", "Acid Attack Victim"),
]


def _disability_type(layout: Layout) -> Tuple[Optional[str], float]:
    flat = layout.flat
    cands: List[Cand] = []
    # What the certificate says of this person, before what its table lists.
    for lead, score in (
        (r"case\s+of", 3.0),
        (r"following\s+category", 3.0),
        (r"disability\s+type", 3.0),
        (r"affected\s+with|suffer\w*\s+from|she\s+is|he\s+is", 2.0),
    ):
        for m in re.finditer(lead, flat, re.I):
            after = flat[m.end() : m.end() + 90]
            hits = [
                (h.start(), name)
                for pattern, name in _DISABILITIES
                if (h := re.search(pattern, after, re.I))
            ]
            if hits:
                at, name = min(hits)
                conf = layout.conf_at(m.end() + at)
                cands.append((score - at / 100.0, name, _conf(score, conf)))
    if not cands:
        named = {n for p, n in _DISABILITIES if re.search(p, flat, re.I)}
        if len(named) == 1:
            cands.append((1.0, named.pop(), 0.75))
    return best(cands)


def _disability_percentage(layout: Layout) -> Tuple[Optional[object], float]:
    flat = re.sub(r"(?<=\d)[oO](?=\s*[%oO])", "0", layout.flat)
    cands: List[Cand] = []
    for m in re.finditer(r"(?<![\d.])(\d{1,3}(?:\.\d{1,2})?)\s*%", flat):
        value = float(m.group(1))
        if not 0 < value <= 100:
            continue
        before, after = flat[max(0, m.start() - 70) : m.start()], flat[m.end() : m.end() + 60]
        score = 1.0
        if re.search(r"\b(?:he|she|she/he|he/she|\(c\))\W+(?:he\W+)?has\s*$|has\s*$", before, re.I):
            score += 2.0
        if re.search(r"disability\s+in\s+\w+\s+case\s+is\s*$|%\s+of\s+disability\W*$", before, re.I):
            score += 2.0
        if re.search(r"overall|total|combined", after[:45] + before[-25:], re.I):
            score += 2.0
        # "(Forty Five Percent)": the words settle a misread digit.
        said = [v for v, _ in words_amounts(after)]
        agrees = value in said or bool(
            value == 100 and re.search(r"hundred", after, re.I)
        )
        plain = _tens_in_words(after)
        agrees = agrees or plain == value
        score += 1.0 if agrees else 0.0
        conf = layout.conf_at(m.start())
        conf = _conf(3.0, conf) if agrees else min(_conf(score, conf), UNCONFIRMED)
        cands.append((score, int(value) if value.is_integer() else value, conf))
    return best(cands)


def _tens_in_words(text: str) -> Optional[int]:
    """The first number in words up to ninety nine: "Forty Five", "Fifty"."""
    from app.services.layout_extract import _NUMBER_WORDS

    total = None
    for word in re.findall(r"[A-Za-z]+", text)[:6]:
        value = _NUMBER_WORDS.get(word.lower())
        if value is None:
            if total is not None:
                break
            continue
        if total is None:
            total = value
        elif total >= 20 and total % 10 == 0 and value < 10:
            return total + value
        else:
            break
    return total


def disability(layout: Layout) -> Tuple[Values, Confs]:
    values: Values = {
        "disability_percentage": None,
        "disability_type": None,
        "certificate_number": None,
        "applicant_name": None,
    }
    confs: Confs = {k: 0.0 for k in values}
    values["disability_percentage"], confs["disability_percentage"] = (
        _disability_percentage(layout)
    )
    values["disability_type"], confs["disability_type"] = _disability_type(layout)
    values["certificate_number"], confs["certificate_number"] = certificate_number(
        layout,
        [
            ("certificate no", 3.0),
            ("certificate number", 3.0),
            ("certificate/udid no", 3.0),
            ("id no.of person with disability", 3.0),
            ("id no. of person with", 3.0),
            ("ud id", 2.0),
            ("registration no", 1.0),
        ],
    )
    names = name_from_sentence(layout) + name_from_labels(
        layout,
        [
            ("name of the person", 3.0),
            ("name of the patient", 3.0),
            ("shri/smt/kum", 2.5),
            ("name", 1.0),
        ],
        r"father|mother|husband|guardian|hospital|relation|affected|body\s+part|doctor|\bdr\b",
    )
    values["applicant_name"], confs["applicant_name"] = best_name(names)
    return values, confs


# ------------------------------------------------------------------ admission / offer letter


def offer_letter(layout: Layout) -> Tuple[Values, Confs]:
    """The candidate only: the job-offer fields stay with the text patterns."""
    names = name_from_labels(
        layout,
        [
            ("candidate's name", 3.5),
            ("candidate name", 3.5),
            ("name of the candidate", 3.5),
            ("name of the applicant", 3.5),
            ("name of the student", 3.5),
            ("student name", 3.5),
            ("applicant name", 3.5),
            ("full name", 3.0),
            ("name", 2.0),
        ],
        r"father|mother|husband|guardian|parent|institut|college|school|universit|course|program|branch|bank|"
        r"scheme|centre|center|company|board",
    )
    names += name_from_sentence(layout) + _titled_lines(layout)[:1]
    for pattern, score in (
        (r"\bdear\s+(?!student|candidate|applicant|sir|madam|parent)", 2.6),
        (r"\bI\s*[,.]\s*(?=[A-Z]{2,}\s)", 2.8),
    ):
        for m in re.finditer(pattern, layout.flat, re.I if "dear" in pattern else 0):
            name = parse_name(layout.flat[m.end() : m.end() + 60])
            conf = layout.conf_at(m.end())
            if name and conf >= 0.85:
                names.append((score, name, _conf(score, conf, 0.9)))
    name, conf = best_name(names)
    return {"candidate_name": name}, {"candidate_name": conf}


EXTRACTORS: Dict[str, Callable[[Layout], Tuple[Values, Confs]]] = {
    "BANK_PASSBOOK": passbook,
    "DISABILITY_CERT": disability,
    "OFFER_LETTER": offer_letter,
}
