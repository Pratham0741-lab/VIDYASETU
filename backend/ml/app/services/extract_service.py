import re
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
import numpy as np

from app.config import settings
from app.errors import AppError, ErrorCode
from app.services.classify_service import CANONICAL_DOCUMENT_TYPES, classify_document
from app.services.field_boxes import field_boxes
from app.services.ocr_repair import repair_ocr_text
from app.services.layout_extract import EXTRACTORS as LAYOUT_EXTRACTORS, Layout
from app.services.layout_other import EXTRACTORS as OTHER_LAYOUT_EXTRACTORS
from app.services.ocr_service import OcrPage, devanagari_page, ocr_page, ocr_variants, upright_page, words_as_stored

STOP_NAME_WORDS = {
    "is", "are", "was", "belongs", "belonging", "currently", "affected", "bearing",
    "having", "son", "daughter", "wife", "care", "c/o", "s/o", "d/o", "w/o",
    "residing", "resident", "student", "roll", "subject", "account", "who",
    "under", "of", "and", "the", "a", "an", "at", "to", "for", "with", "dated", "date",
    "terms", "we", "pleased", "in", "from"
}

TITLES = {
    "mr", "mr.", "mrs", "mrs.", "ms", "ms.", "shri", "shree", "smt", "smt.", "dr", "dr.", "prof", "prof."
}


def normalize_date(date_str: str) -> Optional[str]:
    """Normalizes date string to YYYY-MM-DD format if possible."""
    cleaned = date_str.strip()
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y-%m-%d", "%Y/%m/%d", "%d/%m/%y", "%d-%m-%y"):
        try:
            dt = datetime.strptime(cleaned, fmt)
            return dt.strftime("%Y-%m-%d")
        except ValueError:
            continue
    return cleaned


def parse_numeric(val_str: str) -> Optional[float]:
    """Parses clean numeric float/int from formatted currency or number string."""
    cleaned = re.sub(r"[^\d.]", "", val_str)
    if not cleaned:
        return None
    try:
        val = float(cleaned)
        return int(val) if val.is_integer() else val
    except ValueError:
        return None


def _label(pattern: str) -> str:
    """A field label: at the start of a line with an optional ':' or '-'
    (label:value lines, and two-column tables where OCR puts the value after the
    label), or later in a line when followed by ':' / '-' ("Roll No: 1  Name: X")."""
    return rf"(?:^[ \t]*(?:{pattern})[ \t]*[:\-]?|\b(?:{pattern})[ \t]*[:\-])[ \t]*"


# A "name" label belonging to a relative ("Father's Name:", "Father / Husband Name").
_RELATIVE_BEFORE = re.compile(
    r"(?:father|mother|husband|guardian|spouse)'?s?(?:\s*/\s*\w+'?s?)?\s*$", re.IGNORECASE
)


# Labels that follow a name on each document type (same line in some layouts,
# e.g. "Name: X   Age: 19"). A name ends where the next field label begins.
_COMMON_NEXT = [
    r"father'?s?(?:\s*/\s*husband'?s?)?\s+name", r"father\s*/\s*husband", r"mother'?s?\s+name",
    r"husband'?s?\s+name", r"guardian", r"s/o", r"d/o", r"w/o", r"address", r"date", r"signature",
]
NEXT_FIELD_LABELS: Dict[str, List[str]] = {
    "INCOME_CERTIFICATE": _COMMON_NEXT + [r"annual", r"income", r"occupation", r"relation", r"certificate", r"village"],
    "CASTE_CERTIFICATE": _COMMON_NEXT + [r"caste", r"tribe", r"category", r"community", r"village", r"district",
                                         r"certificate", r"cert\."],
    "MARKSHEET": _COMMON_NEXT + [r"roll", r"registration", r"reg\.", r"enrol?lment", r"seat", r"school", r"college",
                                 r"programme", r"course", r"examination", r"centre"],
    "FEE_RECEIPT": _COMMON_NEXT + [r"course", r"class", r"branch", r"semester", r"programme", r"receipt", r"roll",
                                   r"amount", r"tuition", r"fee"],
    "BANK_PASSBOOK": _COMMON_NEXT + [r"account", r"a/c", r"ifsc", r"cif", r"branch", r"nominee", r"micr",
                                     r"customer", r"mobile"],
    "BONAFIDE": _COMMON_NEXT + [r"course", r"class", r"year", r"academic", r"session", r"roll", r"programme",
                                r"department"],
    "DISABILITY_CERT": _COMMON_NEXT + [r"age", r"sex", r"gender", r"type", r"percentage", r"disability",
                                       r"certificate", r"registration"],
    "OFFER_LETTER": _COMMON_NEXT + [r"designation", r"position", r"ctc", r"salary", r"joining", r"employee"],
}


def extract_person_name_with_quality(
    text: str, prefix_patterns: List[str], stop_labels: Optional[List[str]] = None
) -> Optional[Tuple[str, float]]:
    """
    Extracts person name and assesses evidence quality.
    Returns (name_str, quality_factor) where quality_factor is:
    - 0.93 for complete, multi-token capitalized name
    - 0.55 for degraded / single-token name

    The name is read from after a prefix to the end of that line (OCR keeps the
    page's lines), cut at the first next-field label of the document type
    (stop_labels) or a clause delimiter - never across into another field.
    """
    stop = re.compile(r"\b(?:" + "|".join(stop_labels) + r")\b", re.IGNORECASE) if stop_labels else None
    for pat in prefix_patterns:
        for match in re.finditer(pat, text, re.IGNORECASE | re.MULTILINE):
            line_start = text.rfind("\n", 0, match.start()) + 1
            if _RELATIVE_BEFORE.search(text[line_start:match.start()]):
                continue  # a relative's name, not the holder's
            start_pos = match.end()
            line_end = text.find("\n", start_pos)
            line = text[start_pos:] if line_end == -1 else text[start_pos:line_end]
            # Take the clause up to a delimiter, then up to the next field label
            clause = re.split(r"[,;\(\)]", line)[0]
            if stop:
                cut = stop.search(clause)
                if cut:
                    clause = clause[:cut.start()]
            raw_tokens = clause.split()
            name_tokens = []
            for token in raw_tokens:
                cleaned_token = re.sub(r"[^\w]", "", token)
                if not cleaned_token:
                    continue
                lower_token = cleaned_token.lower()
                # Skip leading titles if name hasn't started yet
                if not name_tokens and lower_token in TITLES:
                    continue
                # If stop word or digits reached, end name extraction
                if lower_token in STOP_NAME_WORDS or cleaned_token.isdigit():
                    break
                # Valid name token: alphabetic and capitalized
                if cleaned_token.isalpha():
                    name_tokens.append(cleaned_token.capitalize())
                else:
                    break

            if len(name_tokens) >= 2:
                return " ".join(name_tokens), 0.93
            elif len(name_tokens) == 1 and len(name_tokens[0]) > 2:
                return name_tokens[0], 0.55
    return None


class FieldExtractor:
    """Base class for document-type specific field extractors."""

    def extract(self, text: str, ocr_conf: float) -> Tuple[Dict[str, Any], Dict[str, float]]:
        raise NotImplementedError


class IncomeCertificateExtractor(FieldExtractor):
    def extract(self, text: str, ocr_conf: float) -> Tuple[Dict[str, Any], Dict[str, float]]:
        values: Dict[str, Any] = {
            "family_income_annual": None,
            "issued_date": None,
            "certificate_number": None,
            "applicant_name": None,
        }
        confs: Dict[str, float] = {k: 0.0 for k in values}

        # 1. Family Income Annual
        inc_match_primary = re.search(
            r"(?:annual(?:\s+family)?\s+income|family\s+income|gross\s+annual\s+income|income\s+from\s+all\s+sources)[^:\d]{0,60}[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+)",
            text,
            re.IGNORECASE,
        )
        if inc_match_primary:
            val = parse_numeric(inc_match_primary.group(1))
            if val is not None:
                values["family_income_annual"] = int(val)
                confs["family_income_annual"] = round(min(0.96, max(0.70, ocr_conf * 0.98)), 2)
        else:
            inc_match_sec = re.search(r"is\s+(?:rs\.?|inr|₹)?\s*([\d,]+)\s*(?:\([^)]+\))?\s*per annum", text, re.IGNORECASE)
            if inc_match_sec:
                val = parse_numeric(inc_match_sec.group(1))
                if val is not None:
                    values["family_income_annual"] = int(val)
                    confs["family_income_annual"] = round(min(0.85, max(0.60, ocr_conf * 0.85)), 2)
            else:
                inc_match_fb = re.search(r"(?:rs\.?|inr|₹)\s*([\d,]+)", text, re.IGNORECASE)
                if inc_match_fb:
                    val = parse_numeric(inc_match_fb.group(1))
                    if val is not None and val > 1000:
                        values["family_income_annual"] = int(val)
                        confs["family_income_annual"] = round(min(0.60, max(0.40, ocr_conf * 0.55)), 2)

        # 2. Issued Date
        date_match = re.search(
            r"(?:issued\s+by:[^,\n]+date|date|issued\s+date|date\s+of\s+issue|dated)\s*[:\-]?\s*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}|\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})",
            text,
            re.IGNORECASE,
        )
        if date_match:
            raw_d = date_match.group(1)
            norm_d = normalize_date(raw_d)
            values["issued_date"] = norm_d
            is_full_date = bool(re.search(r"\b\d{4}\b", raw_d)) and norm_d != raw_d
            if is_full_date:
                confs["issued_date"] = round(min(0.94, max(0.68, ocr_conf * 0.95)), 2)
            else:
                confs["issued_date"] = round(min(0.60, max(0.40, ocr_conf * 0.55)), 2)

        # 3. Certificate Number
        cert_match = re.search(
            r"(?:certificate\s+(?:no|number)|cert\.?\s*no\.?)\s*[:\-]?\s*([A-Za-z0-9\/\-_]+)",
            text,
            re.IGNORECASE,
        )
        if cert_match:
            cert_val = cert_match.group(1).strip()
            values["certificate_number"] = cert_val
            is_structured = bool(re.search(r"[A-Za-z0-9]+[\/\-_][A-Za-z0-9]+", cert_val)) and len(cert_val) >= 8
            if is_structured:
                confs["certificate_number"] = round(min(0.95, max(0.70, ocr_conf * 0.96)), 2)
            else:
                # Truncated or degraded certificate number missing standard prefix
                confs["certificate_number"] = round(min(0.55, max(0.35, ocr_conf * 0.52)), 2)

        # 4. Applicant Name
        name_res = extract_person_name_with_quality(
            text,
            [
                r"sources\s+of\s+",
                r"certify\s+that\s+",
                r"in\s+respect\s+of\s+",
                _label(r"(?:applicant'?s?\s+)?name(?:\s+of\s+(?:the\s+)?applicant)?"),
            ],
            NEXT_FIELD_LABELS["INCOME_CERTIFICATE"],
        )
        if name_res:
            name, name_quality = name_res
            values["applicant_name"] = name
            confs["applicant_name"] = round(min(0.95, max(0.40, ocr_conf * name_quality)), 2)

        return values, confs


class CasteCertificateExtractor(FieldExtractor):
    def extract(self, text: str, ocr_conf: float) -> Tuple[Dict[str, Any], Dict[str, float]]:
        values: Dict[str, Any] = {
            "category": None,
            # api contract: the key on Phase 3's sensitive-field list (redacted/encrypted at rest).
            "caste_cert_number": None,
            "issued_date": None,
            "applicant_name": None,
        }
        confs: Dict[str, float] = {k: 0.0 for k in values}

        # 1. Category
        cat_match = re.search(
            r"\b(Scheduled Caste|Scheduled Tribe|Other Backward Class(?:es)?|SC|ST|OBC|EWS|General)\b",
            text,
            re.IGNORECASE,
        )
        if cat_match:
            matched = cat_match.group(1).upper()
            if "SCHEDULED CASTE" in matched or matched == "SC":
                category = "SC"
            elif "SCHEDULED TRIBE" in matched or matched == "ST":
                category = "ST"
            elif "BACKWARD" in matched or matched == "OBC":
                category = "OBC"
            elif matched == "EWS":
                category = "EWS"
            else:
                category = "GENERAL"
            values["category"] = category
            confs["category"] = round(min(0.95, max(0.70, ocr_conf * 0.96)), 2)

        # 2. Certificate Number
        cert_match = re.search(
            r"(?:certificate\s+(?:no|number)|cert\.?\s*no\.?)\s*[:\-]?\s*([A-Za-z0-9\/\-_]+)",
            text,
            re.IGNORECASE,
        )
        if cert_match:
            cert_val = cert_match.group(1).strip()
            values["caste_cert_number"] = cert_val
            is_structured = bool(re.search(r"[A-Za-z0-9]+[\/\-_][A-Za-z0-9]+", cert_val)) and len(cert_val) >= 8
            if is_structured:
                confs["caste_cert_number"] = round(min(0.95, max(0.70, ocr_conf * 0.96)), 2)
            else:
                confs["caste_cert_number"] = round(min(0.55, max(0.35, ocr_conf * 0.52)), 2)

        # 3. Issued Date
        date_match = re.search(
            r"(?:date|issued\s+date|date\s+of\s+issue|dated)\s*[:\-]?\s*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}|\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})",
            text,
            re.IGNORECASE,
        )
        if date_match:
            raw_d = date_match.group(1)
            norm_d = normalize_date(raw_d)
            values["issued_date"] = norm_d
            is_full = bool(re.search(r"\b\d{4}\b", raw_d)) and norm_d != raw_d
            confs["issued_date"] = round(min(0.94 if is_full else 0.58, max(0.40, ocr_conf * (0.95 if is_full else 0.55))), 2)

        # 4. Applicant Name
        name_res = extract_person_name_with_quality(
            text,
            [
                r"certify\s+that\s+",
                _label(r"(?:applicant'?s?\s+)?name(?:\s+of\s+(?:the\s+)?applicant)?"),
            ],
            NEXT_FIELD_LABELS["CASTE_CERTIFICATE"],
        )
        if name_res:
            name, quality = name_res
            values["applicant_name"] = name
            confs["applicant_name"] = round(min(0.95, max(0.40, ocr_conf * quality)), 2)

        return values, confs


class MarksheetExtractor(FieldExtractor):
    def extract(self, text: str, ocr_conf: float) -> Tuple[Dict[str, Any], Dict[str, float]]:
        values: Dict[str, Any] = {
            "roll_number": None,
            "candidate_name": None,
            "percentage": None,
            "marks_obtained": None,
            "total_marks": None,
            "passing_year": None,
        }
        confs: Dict[str, float] = {k: 0.0 for k in values}

        # 1. Roll Number
        roll_match = re.search(
            r"(?:roll\s*(?:no|number)|reg(?:istration)?\s*(?:no|number))\s*[:\-]?\s*([A-Za-z0-9\-]+)",
            text,
            re.IGNORECASE,
        )
        if roll_match:
            r_val = roll_match.group(1).strip()
            values["roll_number"] = r_val
            is_full = len(r_val) >= 6
            confs["roll_number"] = round(min(0.96 if is_full else 0.58, max(0.40, ocr_conf * (0.98 if is_full else 0.55))), 2)

        # 2. Candidate Name
        name_res = extract_person_name_with_quality(
            text,
            [
                _label(r"(?:candidate'?s?|student'?s?)\s+name|name\s+of\s+(?:the\s+)?(?:candidate|student)|name"),
            ],
            NEXT_FIELD_LABELS["MARKSHEET"],
        )
        if name_res:
            name, quality = name_res
            values["candidate_name"] = name
            confs["candidate_name"] = round(min(0.95, max(0.40, ocr_conf * quality)), 2)

        # 3. Marks obtained / Total Marks
        marks_match = re.search(
            r"(?:total\s+)?marks\s+obtained\s*[:\-]?\s*(\d+)\s*\/\s*(\d+)",
            text,
            re.IGNORECASE,
        )
        if marks_match:
            values["marks_obtained"] = int(marks_match.group(1))
            values["total_marks"] = int(marks_match.group(2))
            confs["marks_obtained"] = round(min(0.95, max(0.70, ocr_conf * 0.96)), 2)
            confs["total_marks"] = round(min(0.95, max(0.70, ocr_conf * 0.96)), 2)
        else:
            obt_match = re.search(r"(?:total\s+)?marks\s+obtained\s*[:\-]?\s*(\d+)", text, re.IGNORECASE)
            if obt_match:
                values["marks_obtained"] = int(obt_match.group(1))
                confs["marks_obtained"] = round(min(0.90, max(0.65, ocr_conf * 0.90)), 2)

        # 4. Percentage
        pct_match = re.search(
            r"percentage\s*[:\-]?\s*(\d{1,3}(?:\.\d+)?)\s*%?",
            text,
            re.IGNORECASE,
        )
        if pct_match:
            values["percentage"] = float(pct_match.group(1))
            confs["percentage"] = round(min(0.95, max(0.70, ocr_conf * 0.96)), 2)
        elif values["marks_obtained"] is not None and values["total_marks"] is not None and values["total_marks"] > 0:
            calc_pct = round((values["marks_obtained"] / values["total_marks"]) * 100.0, 2)
            values["percentage"] = calc_pct
            confs["percentage"] = round(min(0.88, max(0.60, ocr_conf * 0.88)), 2)

        # 5. Passing Year
        year_match = re.search(
            r"(?:examination\s+(\d{4})|year\s*[:\-]?\s*(\d{4})|\b(20\d{2})\b)",
            text,
            re.IGNORECASE,
        )
        if year_match:
            year_val = next(g for g in year_match.groups() if g)
            values["passing_year"] = int(year_val)
            confs["passing_year"] = round(min(0.92, max(0.65, ocr_conf * 0.92)), 2)

        return values, confs


class FeeReceiptExtractor(FieldExtractor):
    def extract(self, text: str, ocr_conf: float) -> Tuple[Dict[str, Any], Dict[str, float]]:
        values: Dict[str, Any] = {
            "receipt_number": None,
            "transaction_id": None,
            "amount_paid": None,
            "payment_date": None,
            "student_name": None,
        }
        confs: Dict[str, float] = {k: 0.0 for k in values}

        # 1. Receipt Number
        rec_match = re.search(
            r"receipt\s*(?:no|number)\s*[:\-]?\s*([A-Za-z0-9\/\-_]+)",
            text,
            re.IGNORECASE,
        )
        if rec_match:
            rec_val = rec_match.group(1).strip()
            values["receipt_number"] = rec_val
            is_full = len(rec_val) >= 6
            confs["receipt_number"] = round(min(0.95 if is_full else 0.58, max(0.40, ocr_conf * (0.96 if is_full else 0.55))), 2)

        # 2. Transaction ID
        txn_match = re.search(
            r"transaction\s*(?:id|no|ref)\s*[:\-]?\s*([A-Za-z0-9\/\-_]+)",
            text,
            re.IGNORECASE,
        )
        if txn_match:
            txn_val = txn_match.group(1).strip()
            values["transaction_id"] = txn_val
            is_full = len(txn_val) >= 6
            confs["transaction_id"] = round(min(0.95 if is_full else 0.58, max(0.40, ocr_conf * (0.96 if is_full else 0.55))), 2)

        # 3. Amount Paid
        amt_match = re.search(
            r"(?:total\s+)?amount\s*(?:paid)?\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{2})?)",
            text,
            re.IGNORECASE,
        )
        if amt_match:
            val = parse_numeric(amt_match.group(1))
            if val is not None and val >= 10:  # "Amount 1 2 3": a table's row numbers
                values["amount_paid"] = val
                confs["amount_paid"] = round(min(0.96, max(0.70, ocr_conf * 0.97)), 2)

        # 4. Payment Date
        date_match = re.search(
            r"(?:payment\s+)?date\s*[:\-]?\s*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}|\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})",
            text,
            re.IGNORECASE,
        )
        if date_match:
            raw_d = date_match.group(1)
            norm_d = normalize_date(raw_d)
            values["payment_date"] = norm_d
            is_full = bool(re.search(r"\b\d{4}\b", raw_d)) and norm_d != raw_d
            confs["payment_date"] = round(min(0.94 if is_full else 0.58, max(0.40, ocr_conf * (0.95 if is_full else 0.55))), 2)

        # 5. Student Name
        name_res = extract_person_name_with_quality(
            text,
            [
                _label(r"student'?s?\s+name|name\s+of\s+(?:the\s+)?student|name"),
                r"received\s+(?:with\s+thanks\s+)?from\s+",
            ],
            NEXT_FIELD_LABELS["FEE_RECEIPT"],
        )
        if name_res:
            name, quality = name_res
            values["student_name"] = name
            confs["student_name"] = round(min(0.95, max(0.40, ocr_conf * quality)), 2)

        return values, confs


class BankPassbookExtractor(FieldExtractor):
    def extract(self, text: str, ocr_conf: float) -> Tuple[Dict[str, Any], Dict[str, float]]:
        # api contract: one "bank_account" field ("IFSC:ACCOUNT", the format used
        # at registration) - the key on Phase 3's sensitive-field list, so the
        # api redacts/encrypts it. Separate account/IFSC keys would be stored
        # as plain text.
        values: Dict[str, Any] = {
            "bank_account": None,
            "account_holder_name": None,
            "bank_name": None,
        }
        confs: Dict[str, float] = {k: 0.0 for k in values}

        # 1. Account Number
        acc_match = re.search(
            r"(?:account|a\/c)\s*(?:no|number)?\s*[:\-]?\s*(\d{9,18})\b",
            text,
            re.IGNORECASE,
        )
        # 2. IFSC Code
        ifsc_match = re.search(r"\b([A-Z]{4}0[A-Z0-9]{6})\b", text)

        # Combined: an account needs the number; the IFSC qualifies it when read.
        if acc_match:
            account = acc_match.group(1).strip()
            acc_conf = round(min(0.97, max(0.72, ocr_conf * 0.98)), 2)
            if ifsc_match:
                ifsc_conf = round(min(0.98, max(0.75, ocr_conf * 0.99)), 2)
                values["bank_account"] = f"{ifsc_match.group(1).strip()}:{account}"
                confs["bank_account"] = min(acc_conf, ifsc_conf)
            else:
                values["bank_account"] = account
                confs["bank_account"] = acc_conf

        # 3. Account Holder Name
        name_res = extract_person_name_with_quality(
            text,
            [
                _label(r"account\s*holder(?:'?s?\s+name)?|customer\s+name|name"),
            ],
            NEXT_FIELD_LABELS["BANK_PASSBOOK"],
        )
        if name_res:
            name, quality = name_res
            values["account_holder_name"] = name
            confs["account_holder_name"] = round(min(0.95, max(0.40, ocr_conf * quality)), 2)

        # 4. Bank Name
        bank_match = re.search(
            r"\b(STATE BANK OF INDIA|HDFC BANK|ICICI BANK|PUNJAB NATIONAL BANK|BANK OF BARODA|CANARA BANK|UNION BANK OF INDIA|AXIS BANK|INDIAN BANK|BANK OF INDIA)\b",
            text,
            re.IGNORECASE,
        )
        if bank_match:
            values["bank_name"] = bank_match.group(1).strip().upper()
            confs["bank_name"] = round(min(0.95, max(0.70, ocr_conf * 0.96)), 2)

        return values, confs


class BonafideExtractor(FieldExtractor):
    def extract(self, text: str, ocr_conf: float) -> Tuple[Dict[str, Any], Dict[str, float]]:
        values: Dict[str, Any] = {
            "student_name": None,
            "institution_name": None,
            "academic_year": None,
            "issued_date": None,
        }
        confs: Dict[str, float] = {k: 0.0 for k in values}

        # 1. Student Name
        name_res = extract_person_name_with_quality(
            text,
            [
                r"certify\s+that\s+",
                _label(r"student'?s?\s+name|name\s+of\s+(?:the\s+)?student|name"),
            ],
            NEXT_FIELD_LABELS["BONAFIDE"],
        )
        if name_res:
            name, quality = name_res
            values["student_name"] = name
            confs["student_name"] = round(min(0.95, max(0.40, ocr_conf * quality)), 2)

        # 2. Institution Name (from first header line or context)
        first_line = text.strip().split("\n")[0].strip()
        if len(first_line) > 5 and not re.search(r"certif|bonafide", first_line, re.IGNORECASE):
            values["institution_name"] = first_line
            confs["institution_name"] = round(min(0.90, max(0.60, ocr_conf * 0.90)), 2)
        else:
            inst_match = re.search(
                r"(?:student\s+of\s+([A-Za-z\s&]{4,40}?)(?:,|\n|currently))",
                text,
                re.IGNORECASE,
            )
            if inst_match:
                values["institution_name"] = inst_match.group(1).strip()
                confs["institution_name"] = round(min(0.85, max(0.55, ocr_conf * 0.85)), 2)

        # 3. Academic Year / Session
        year_match = re.search(
            r"(?:academic\s+(?:session|year)|session)\s*[:\-]?\s*(\d{4}\s*[\-\/]\s*\d{2,4})",
            text,
            re.IGNORECASE,
        )
        if year_match:
            values["academic_year"] = year_match.group(1).strip()
            confs["academic_year"] = round(min(0.92, max(0.65, ocr_conf * 0.93)), 2)

        # 4. Issued Date
        date_match = re.search(
            r"(?:date|dated)\s*[:\-]?\s*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}|\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})",
            text,
            re.IGNORECASE,
        )
        if date_match:
            raw_d = date_match.group(1)
            norm_d = normalize_date(raw_d)
            values["issued_date"] = norm_d
            is_full = bool(re.search(r"\b\d{4}\b", raw_d)) and norm_d != raw_d
            confs["issued_date"] = round(min(0.94 if is_full else 0.58, max(0.40, ocr_conf * (0.95 if is_full else 0.55))), 2)

        return values, confs


class DisabilityCertExtractor(FieldExtractor):
    def extract(self, text: str, ocr_conf: float) -> Tuple[Dict[str, Any], Dict[str, float]]:
        values: Dict[str, Any] = {
            "disability_percentage": None,
            "disability_type": None,
            "certificate_number": None,
            "applicant_name": None,
        }
        confs: Dict[str, float] = {k: 0.0 for k in values}

        # 1. Disability Percentage
        pct_match = re.search(
            r"(?:percentage\s+of\s+disability|disability\s*(?:percentage|ratio))?\s*[:\-]?\s*(\d{1,3}(?:\.\d+)?)\s*%",
            text,
            re.IGNORECASE,
        )
        if pct_match:
            val = float(pct_match.group(1))
            values["disability_percentage"] = int(val) if val.is_integer() else val
            confs["disability_percentage"] = round(min(0.96, max(0.70, ocr_conf * 0.97)), 2)

        # 2. Disability Type
        type_match = re.search(
            r"\b(Locomotor Disability|Visual Impairment|Hearing Impairment|Speech and Language Disability|Mental Illness|Multiple Disabilities|Intellectual Disability|Physical Handicap)\b",
            text,
            re.IGNORECASE,
        )
        if type_match:
            values["disability_type"] = type_match.group(1).strip()
            confs["disability_type"] = round(min(0.95, max(0.70, ocr_conf * 0.96)), 2)

        # 3. Certificate Number
        cert_match = re.search(
            r"(?:certificate\s+(?:no|number)|cert\.?\s*no\.?)\s*[:\-]?\s*([A-Za-z0-9\/\-_]+)",
            text,
            re.IGNORECASE,
        )
        if cert_match:
            cert_val = cert_match.group(1).strip()
            values["certificate_number"] = cert_val
            is_structured = bool(re.search(r"[A-Za-z0-9]+[\/\-_][A-Za-z0-9]+", cert_val)) and len(cert_val) >= 8
            if is_structured:
                confs["certificate_number"] = round(min(0.95, max(0.70, ocr_conf * 0.96)), 2)
            else:
                confs["certificate_number"] = round(min(0.55, max(0.35, ocr_conf * 0.52)), 2)

        # 4. Applicant Name
        name_res = extract_person_name_with_quality(
            text,
            [
                r"certify\s+that\s+",
                _label(r"(?:applicant'?s?\s+)?name(?:\s+of\s+(?:the\s+)?applicant)?"),
            ],
            NEXT_FIELD_LABELS["DISABILITY_CERT"],
        )
        if name_res:
            name, quality = name_res
            values["applicant_name"] = name
            confs["applicant_name"] = round(min(0.95, max(0.40, ocr_conf * quality)), 2)

        return values, confs


class OfferLetterExtractor(FieldExtractor):
    def extract(self, text: str, ocr_conf: float) -> Tuple[Dict[str, Any], Dict[str, float]]:
        values: Dict[str, Any] = {
            "candidate_name": None,
            "annual_ctc": None,
            "joining_date": None,
            "designation": None,
        }
        confs: Dict[str, float] = {k: 0.0 for k in values}

        # 1. Candidate Name
        name_res = extract_person_name_with_quality(
            text,
            [
                r"dear\s+",
                _label(r"candidate'?s?\s*name|name"),
                r"offer\s+to\s+",
            ],
            NEXT_FIELD_LABELS["OFFER_LETTER"],
        )
        if name_res:
            name, quality = name_res
            values["candidate_name"] = name
            confs["candidate_name"] = round(min(0.95, max(0.40, ocr_conf * quality)), 2)

        # 2. Annual CTC
        ctc_match = re.search(
            r"(?:cost\s+to\s+company\s*\(ctc\)|ctc|annual\s+salary)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{2})?)",
            text,
            re.IGNORECASE,
        )
        if ctc_match:
            val = parse_numeric(ctc_match.group(1))
            if val is not None:
                values["annual_ctc"] = int(val) if isinstance(val, (int, float)) and float(val).is_integer() else val
                confs["annual_ctc"] = round(min(0.96, max(0.70, ocr_conf * 0.97)), 2)

        # 3. Joining Date
        date_match = re.search(
            r"(?:date\s+of\s+joining|joining\s+date)\s*[:\-]?\s*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}|\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})",
            text,
            re.IGNORECASE,
        )
        if date_match:
            raw_d = date_match.group(1)
            norm_d = normalize_date(raw_d)
            values["joining_date"] = norm_d
            is_full = bool(re.search(r"\b\d{4}\b", raw_d)) and norm_d != raw_d
            confs["joining_date"] = round(min(0.94 if is_full else 0.58, max(0.40, ocr_conf * (0.95 if is_full else 0.55))), 2)

        # 4. Designation
        desig_match = re.search(
            r"(?:employment\s+as\s+|position\s+of\s+|designation\s*[:\-]\s*)([A-Za-z\s]{3,35}?)(?:\.|\n|Terms|with)",
            text,
            re.IGNORECASE,
        )
        if desig_match:
            values["designation"] = desig_match.group(1).strip()
            confs["designation"] = round(min(0.90, max(0.60, ocr_conf * 0.91)), 2)

        # An admission offer / seat allotment letter has no salary, position or
        # joining date: those job-offer fields are not "missing", they do not apply.
        if ADMISSION_LETTER.search(text):
            for key in ("annual_ctc", "joining_date", "designation"):
                if values[key] is None:
                    del values[key]
                    del confs[key]

        return values, confs


ADMISSION_LETTER = re.compile(
    r"admission\s+letter|(?:offer|letter|confirmation)\s+of\s+admission|provisional(?:ly)?\s+admi|"
    r"allotment\s+(?:letter|order)|seat\s+allotment|provisional\s+allotment|allotted\s+(?:a\s+)?seat|"
    r"selected\s+for\s+admission|admitted\s+(?:to|in|into)\s+the",
    re.IGNORECASE,
)


# Confidence penalties: a value needing OCR-noise repair, or read only from a
# preprocessed / rotated pass, is a little less certain than a clean first read.
REPAIRED_TEXT_FACTOR = 0.92
LATER_PASS_FACTOR = 0.95
ENGLISH_ON_DEVANAGARI_FACTOR = 0.85
# Tesseract's Hindi model misreads digits too often to be believed unchecked:
# below the api's review threshold (0.85).
DEVANAGARI_MAX_CONFIDENCE = 0.8


def _found(values: Dict[str, Any]) -> int:
    return sum(1 for v in values.values() if v not in (None, "", []))


# The value each rule-verified type cannot do without (api document-verification.ts).
MANDATORY_FIELD = {
    "INCOME_CERTIFICATE": "family_income_annual",
    "CASTE_CERTIFICATE": "category",
    "MARKSHEET": "percentage",
    "BONAFIDE": "institution_name",
}


def _pass_fields(
    page: OcrPage, extractor: "FieldExtractor", doc_type: Optional[str]
) -> Tuple[List[Tuple[Dict[str, Any], Dict[str, float], float]], str, List[Dict[str, Any]]]:
    """One OCR pass: [(values, confidences, penalty)], the pass text and its words."""
    text, ocr_conf, words = page.text, page.confidence, page.words
    if not text:
        return [], "", []
    if doc_type in LAYOUT_EXTRACTORS:
        v, c = LAYOUT_EXTRACTORS[doc_type](Layout(page))
        return [(v, c, 1.0)], text, words
    # Fields the layout rules answer for; the text patterns read the others.
    owned, owned_confs = {}, {}
    if doc_type in OTHER_LAYOUT_EXTRACTORS:
        owned, owned_confs = OTHER_LAYOUT_EXTRACTORS[doc_type](Layout(page))
    reads = []
    for candidate, penalty in ((text, 1.0), (repair_ocr_text(text), REPAIRED_TEXT_FACTOR)):
        v, c = extractor.extract(candidate, ocr_conf)
        reads.append((
            {k: x for k, x in v.items() if k not in owned},
            {k: x for k, x in c.items() if k not in owned},
            penalty,
        ))
    if owned:
        reads.append((owned, owned_confs, 1.0))
    return reads, text, words


def _done(values: Dict[str, Any], confs: Dict[str, float], doc_type: Optional[str]) -> bool:
    good = settings.ocr_good_enough_confidence
    key = MANDATORY_FIELD.get(doc_type or "")
    if key:
        found = _found(values)
        return values.get(key) not in (None, "", []) and confs.get(key, 0.0) >= good and found * 4 >= len(values) * 3
    return bool(values) and all(values[k] not in (None, "", []) and confs[k] >= good for k in values)


def read_fields_best_effort(
    image: np.ndarray, extractor: "FieldExtractor", doc_type: Optional[str] = None
) -> Tuple[Dict[str, Any], Dict[str, float], str, List[Dict[str, Any]]]:
    """
    Runs OCR passes (ocr_variants: the page upright, squared up and evenly lit
    if it is a photo, then sharpened, enhanced, binarized) until the fields are read confidently, the pass budget is
    spent, or the time budget runs out; per field the most confident value of
    any pass wins. Rule-verified types are read layout-aware (layout_extract).
    Returns merged values and confidences, the text of the most productive
    pass, and the first pass's words (the only ones in the stored file's pixel
    grid, for field_boxes).
    """
    started = time.monotonic()
    values, confs = extractor.extract("", 0.0)
    if doc_type in LAYOUT_EXTRACTORS:
        values = {k: None for k in values}
        confs = {k: 0.0 for k in values}
    best_text, best_score, first_words = "", -1.0, []
    applicable: set = set()
    hindi: Optional[OcrPage] = None
    for index, (_, variant) in enumerate(ocr_variants(image)):
        if index >= settings.ocr_max_passes:
            break
        reads, text, words = _pass_fields(ocr_page(variant), extractor, doc_type)
        if index == 0:
            first_words = words_as_stored(words, upright_page(image)[1], image.shape)
            hindi = devanagari_page(image)
            if hindi is not None:
                # A page in Hindi or Marathi: what the English engine made of it
                # counts for less, and the Hindi reading is one an officer checks.
                reads = [(v, c, penalty * ENGLISH_ON_DEVANAGARI_FACTOR) for v, c, penalty in reads]
                more, hindi_text, _ = _pass_fields(hindi, extractor, doc_type)
                reads += [
                    (v, {k: min(x, DEVANAGARI_MAX_CONFIDENCE) for k, x in c.items()}, penalty)
                    for v, c, penalty in more
                ]
                text = f"{hindi_text}\n{text}"
        factor = 1.0 if index == 0 else LATER_PASS_FACTOR
        if index and hindi is not None:
            factor *= ENGLISH_ON_DEVANAGARI_FACTOR
        pass_score = 0.0
        for v, c, penalty in reads:
            for k, val in v.items():
                if val in (None, "", []):
                    continue
                conf = round(c.get(k, 0.0) * factor * penalty, 2)
                pass_score += conf
                if values.get(k) in (None, "", []) or conf > confs.get(k, 0.0):
                    values[k], confs[k] = val, conf
        if text and pass_score > best_score:
            best_text, best_score = text, pass_score
            # The fields that apply are those of the most productive reading.
            applicable = {k for v, _, _ in reads for k in v}
        # A curled page always gets its straightened reading: long lines are
        # missing from the first one without a trace.
        if _done(values, confs, doc_type) and not (index == 0 and upright_page(image)[0].bent):
            break
        if time.monotonic() - started > settings.ocr_time_budget_s:
            break
    if applicable:
        # Fields the extractor left out for this document (an admission letter
        # has no salary) are not reported as missing.
        values = {k: v for k, v in values.items() if k in applicable}
        confs = {k: v for k, v in confs.items() if k in applicable}
    return values, confs, best_text, first_words


EXTRACTORS: Dict[str, FieldExtractor] = {
    "INCOME_CERTIFICATE": IncomeCertificateExtractor(),
    "CASTE_CERTIFICATE": CasteCertificateExtractor(),
    "MARKSHEET": MarksheetExtractor(),
    "FEE_RECEIPT": FeeReceiptExtractor(),
    "BANK_PASSBOOK": BankPassbookExtractor(),
    "BONAFIDE": BonafideExtractor(),
    "DISABILITY_CERT": DisabilityCertExtractor(),
    "OFFER_LETTER": OfferLetterExtractor(),
}


def extract_document_fields(
    image: np.ndarray,
    raw_bytes: bytes = b"",
    document_type: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Extracts structured fields and per-field confidence from a document image.

    Args:
        image: Decoded OpenCV image matrix.
        raw_bytes: Original raw image bytes.
        document_type: Canonical document type string. If not provided, auto-classifies.

    Returns:
        Dict conforming to {value: dict, confidence: dict, raw_text: str, document_type: str, document_type_confidence: float, low_confidence_auto_classification: bool}.
    """
    auto_classified = False
    doc_type_conf = 1.0
    low_confidence_auto_classification = False

    # 1. Determine or validate document type
    if document_type:
        dt_upper = document_type.strip().upper()
        if dt_upper not in CANONICAL_DOCUMENT_TYPES:
            raise AppError(
                code=ErrorCode.VALIDATION_ERROR,
                message=f"Unsupported document type: '{document_type}'. Must be one of: {CANONICAL_DOCUMENT_TYPES}",
                status_code=400,
            )
        resolved_type = dt_upper
    else:
        auto_classified = True
        classification = classify_document(image, raw_bytes)
        resolved_type = classification["value"]
        doc_type_conf = float(classification["confidence"])
        if doc_type_conf < settings.classify_min_confidence:
            low_confidence_auto_classification = True

    extractor = EXTRACTORS.get(resolved_type)
    if not extractor:
        raise AppError(
            code=ErrorCode.VALIDATION_ERROR,
            message=f"No extractor registered for document type: {resolved_type}",
            status_code=400,
        )

    # 2-3. Best-effort OCR: several passes, each read raw and noise-repaired;
    # per field the most confident value wins. Whatever is read is kept, however
    # partial or uncertain - the api decides what an officer must check.
    values, confidences, raw_text, words = read_fields_best_effort(image, extractor, resolved_type)
    if not raw_text:
        return {
            "value": values,
            "confidence": confidences,
            "raw_text": "",
            "document_type": resolved_type,
            "document_type_confidence": round(doc_type_conf, 2),
            "low_confidence_auto_classification": low_confidence_auto_classification,
            "boxes": {k: None for k in values},
        }

    # 4. Bayesian continuous joint probability scaling:
    # When document_type is auto-classified, P(Field is valid) = P(Field | Type) * P(Type)
    # continuously across the full range [0.0, 1.0] to prevent arbitrary cliff thresholds at classify_min_confidence.
    # Note: clamp is omitted since confidences[k] <= 1.0 ensures confidences[k] * doc_type_conf <= doc_type_conf is an invariant.
    if auto_classified:
        for k in confidences:
            if confidences[k] > 0.0:
                confidences[k] = round(confidences[k] * doc_type_conf, 2)

    return {
        "value": values,
        "confidence": confidences,
        "raw_text": raw_text,
        "document_type": resolved_type,
        "document_type_confidence": round(doc_type_conf, 2),
        "low_confidence_auto_classification": low_confidence_auto_classification,
        # Phase 13D: where each value was read (None: not tied to one place).
        "boxes": field_boxes(values, words, raw_bytes),
    }
