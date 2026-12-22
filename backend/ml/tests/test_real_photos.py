"""
Real-life uploads: a page photographed sideways, upside down, at an angle on a
table or in bad light is typed and read like a flat scan, and the reading rules
hold on the layouts certificates really have. Everything here is made up.
"""

import base64
from collections import OrderedDict

import cv2
import numpy as np
import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.services import layout_extract as rules
from app.services.classify_service import score_document_text
from app.services.layout_extract import EXTRACTORS, Layout, UNCONFIRMED
from app.services.layout_other import EXTRACTORS as OTHER, parse_ifsc
from app.services.ocr_service import (
    OcrPage,
    Segment,
    find_page,
    fit_bend,
    flatten_photo,
    rotate_quarter,
    upright_page,
    words_as_stored,
)
from doc_render import render_document, render_document_layout, true_region
from sample_eval import real_life
from test_extract import SAMPLE_DOCS

INCOME = SAMPLE_DOCS["INCOME_CERTIFICATE"]


def _decode(b64: str) -> np.ndarray:
    return cv2.imdecode(
        np.frombuffer(base64.b64decode(b64), np.uint8), cv2.IMREAD_COLOR
    )


def _encode(img: np.ndarray) -> str:
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return base64.b64encode(buf.tobytes()).decode("utf-8")


async def _post(path: str, body: dict) -> dict:
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        resp = await client.post(f"/v1/documents/{path}", json=body)
    assert resp.status_code == 200, resp.text
    return resp.json()


def page(*rows) -> Layout:
    """A page from rows of cells: each cell "text" or ("text", confidence)."""
    segs = []
    for r, row in enumerate(rows):
        x = 20
        for cell in row if isinstance(row, (list, tuple)) else [row]:
            text, conf = cell if isinstance(cell, tuple) else (cell, 0.97)
            segs.append(
                Segment(text, x, 40 * r, x + 10 * len(text), 40 * r + 24, conf)
            )
            x += max(10 * len(text) + 60, 180)  # columns line up
    return Layout(OcrPage(segs, "test"))


# ------------------------------------------------------------------ the photo


@pytest.mark.asyncio
@pytest.mark.parametrize("turns", [1, 2, 3])
async def test_a_turned_photo_is_typed_and_read_like_an_upright_one(turns):
    img, words = render_document_layout(INCOME)
    b64 = _encode(np.ascontiguousarray(np.rot90(img, -turns)))
    assert (await _post("classify", {"image_base64": b64}))[
        "value"
    ] == "INCOME_CERTIFICATE"
    got = await _post(
        "extract", {"image_base64": b64, "document_type": "INCOME_CERTIFICATE"}
    )
    assert got["value"]["family_income_annual"] == 268000
    assert got["value"]["issued_date"] == "2025-03-14"
    assert got["value"]["applicant_name"] == "Rahul Kumar"
    # The box points at the value in the file as it was uploaded.
    h, w = img.shape[:2]
    x, y, bw, bh = true_region(words, "14/03/2025")
    want = {
        1: (h - y - bh, x, bh, bw),
        2: (w - x - bw, h - y - bh, bw, bh),
        3: (y, w - x - bw, bh, bw),
    }[turns]
    box = got["boxes"]["issued_date"]
    centre = (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    assert want[0] <= centre[0] <= want[0] + want[2], (box, want)
    assert want[1] <= centre[1] <= want[1] + want[3], (box, want)


def test_an_upright_page_costs_no_extra_reading(monkeypatch):
    from app.services import ocr_service

    img = _decode(render_document(INCOME))
    reads = []
    real = ocr_service.ocr_page
    monkeypatch.setattr(
        ocr_service, "ocr_page", lambda im: reads.append(1) or real(im)
    )
    assert upright_page(img)[1] == 0
    assert len(reads) == 1


def test_word_boxes_go_back_to_the_grid_of_the_uploaded_file():
    img = np.zeros((60, 100), np.uint8)
    img[10:15, 20:50] = 255  # a word at x=20, y=10, 30 x 5
    for turns in (0, 1, 2, 3):
        turned = rotate_quarter(img, turns)
        ys, xs = np.where(turned > 0)
        word = {
            "left": int(xs.min()),
            "top": int(ys.min()),
            "width": int(np.ptp(xs)) + 1,
            "height": int(np.ptp(ys)) + 1,
        }
        (back,) = words_as_stored([word], turns, img.shape)
        assert (back["left"], back["top"], back["width"], back["height"]) == (
            20,
            10,
            30,
            5,
        ), turns


def test_a_page_on_a_table_is_cut_out_and_a_scan_is_left_alone():
    scan = _decode(render_document(SAMPLE_DOCS["MARKSHEET"]))
    assert find_page(scan) is None
    assert flatten_photo(scan) is None
    photo = real_life(scan, "phone")
    corners = find_page(photo)
    assert corners is not None
    share = cv2.contourArea(corners) / (photo.shape[0] * photo.shape[1])
    true_share = scan.shape[0] * scan.shape[1] / (photo.shape[0] * photo.shape[1])
    assert abs(share - true_share) < 0.1
    # The shadow is gone: paper is white in every corner of the result.
    flat = flatten_photo(photo)
    h, w = flat.shape
    for part in (flat[: h // 4, : w // 4], flat[-h // 4 :, -w // 4 :]):
        assert np.percentile(part, 80) > 225


@pytest.mark.asyncio
@pytest.mark.parametrize("how", ["phone", "curved", "low_light", "whatsapp", "small"])
async def test_a_bad_photo_still_gives_the_income(how):
    img = real_life(_decode(render_document(INCOME)), how)
    got = await _post(
        "extract",
        {"image_base64": _encode(img), "document_type": "INCOME_CERTIFICATE"},
    )
    assert got["value"]["family_income_annual"] == 268000, how


def test_the_bend_of_a_curled_page_is_measured_from_its_lines():
    w, h = 1000.0, 1400.0
    rng = np.random.default_rng(3)
    lines = []
    for _ in range(60):
        x, y = rng.uniform(100, 900), rng.uniform(50, 1350)
        # A bow of 25 px in the middle, tilted by one degree, a little noisy.
        slope = 25 * np.pi / w * np.cos(np.pi * x / w) + 0.0175
        lines.append((x, y, slope + rng.normal(0, 0.003), rng.uniform(80, 400)))
    lines.append((500.0, 700.0, 0.9, 100.0))  # a misread line
    bend = fit_bend(lines, w, h)
    at = np.array([100.0, 300.0, 500.0, 700.0, 900.0])
    true = 25 * np.sin(np.pi * at / w) + 0.0175 * at
    got = bend.drift(at, np.full(5, 700.0))
    assert np.abs((got - got[2]) - (true - true[2])).max() < 4
    assert bend.bow > 15
    # A flat, tilted page stays exactly that.
    flat = fit_bend([(x, y, 0.05 + rng.normal(0, 0.002), n) for x, y, _, n in lines], w, h)
    assert flat.bow == 0.0 and abs(flat.coef[0] - 0.05) < 0.002


# ------------------------------------------------------------------ the rules


def test_dates_quoted_by_the_form_are_not_the_issue_date():
    v, _ = EXTRACTORS["CASTE_CERTIFICATE"](
        page(
            "CASTE CERTIFICATE",
            "Date-04/02/2025",
            "as prescribed in O.M. No.42/21/49 dated 28-01-1952 as revised",
        )
    )
    assert v["issued_date"] == "2025-02-04"
    assert rules._issue_dates("Date: 14/03/2999") == []


def test_government_order_and_helpline_are_not_the_certificate_number():
    v, _ = EXTRACTORS["INCOME_CERTIFICATE"](
        page(
            ["No. 98765401", "Date: 27/10/2020"],
            "INCOME CERTIFICATE",
            "(G.O.Ms.No.111, Revenue Department)",
            "Please call 155300 and quote the Certificate Number to the operator, or visit the site.",
        )
    )
    assert v["certificate_number"] == "98765401"


def test_digits_printed_behind_the_text_are_not_the_income():
    v, _ = EXTRACTORS["INCOME_CERTIFICATE"](
        page(
            "414231323334353637383930",
            ["Annual Income of the family", "14231"],
        )
    )
    assert v["family_income_annual"] is None


def test_a_year_is_not_the_certificate_number():
    assert rules.parse_identifier("(Valid for the Financial Year 2023-2024)") is None
    assert rules.parse_identifier("E-ABC/2023 123456") == "E-ABC/2023/123456"
    v, c = EXTRACTORS["INCOME_CERTIFICATE"](page("Certificate No E-ABC/2023"))
    assert v["certificate_number"] == "E-ABC/2023"
    assert c["certificate_number"] <= UNCONFIRMED


def test_a_misspelt_fathers_name_is_not_the_candidate():
    v, _ = EXTRACTORS["MARKSHEET"](page(["Fatther's Name Sh", "ASHOK VERMA"]))
    assert v["candidate_name"] is None


def test_a_number_under_column_headings():
    v, _ = EXTRACTORS["MARKSHEET"](
        page(
            ["CENTRE NO.", "SCHOOL NO.", "ROLL NUMBER", "77-123987"],
            ["99007", "990011", "1234509876"],
        )
    )
    assert v["roll_number"] == "1234509876"


@pytest.mark.parametrize(
    "rows, name",
    [
        ([["Certified that:", ("E BH / ASHA VERMA", 0.81)]], "Asha Verma"),
        ([["Candidate's", "ASHA VERMA", "Roll No"], ["Name:"]], "Asha Verma"),
        ([["Candidate's Name", ("E4EG1 M1M", 0.6), "ASHA VERMA"]], "Asha Verma"),
        ([["SHRI / SUSHRI", "ASHA VERMA", "WHOSE"]], "Asha Verma"),
        (["ASHA VERMA", "This is to certify that", ["914", "xx"]], "Asha Verma"),
        (
            ["(according to the Board's record)- ASHA VERMA"],
            "Asha Verma",
        ),
    ],
)
def test_names_on_bilingual_and_wrapped_marksheets(rows, name):
    v, _ = EXTRACTORS["MARKSHEET"](page(*rows))
    assert v["candidate_name"] == name


def test_names_in_certificate_sentences():
    v, _ = EXTRACTORS["INCOME_CERTIFICATE"](
        page(
            "This is to certify that Annual Income of the Family of Mr. ASHOK VERMA son of Mr. X"
        )
    )
    assert v["applicant_name"] == "Ashok Verma"
    v, _ = EXTRACTORS["CASTE_CERTIFICATE"](
        page(["This is to curtify that", "ASHOK VERMA", "son of"])
    )
    assert v["applicant_name"] == "Ashok Verma"
    v, c = EXTRACTORS["BONAFIDE"](
        page("This is to certify that Ms. Asha D/o Ram Verma is a regular student")
    )
    assert v["student_name"] == "Asha"
    assert c["student_name"] <= UNCONFIRMED  # one word: an officer looks at it


def test_the_exam_year_written_as_a_month_and_never_the_birth_year():
    assert (
        EXTRACTORS["MARKSHEET"](page(["SCIENCE", "S098765", "FEBRUARY-24"]))[0][
            "passing_year"
        ]
        == 2024
    )
    v, _ = EXTRACTORS["MARKSHEET"](
        page("Senior Secondary Examination", "05-05-1999 (FIFTH MAY NINETEEN HUNDRED)")
    )
    assert v["passing_year"] is None


def _marks(total: str, *more) -> Layout:
    return page(
        ["ENGLISH", "100", "061"],
        ["PHYSICS", "100", "072"],
        ["CHEMISTRY", "100", "067"],
        ["MATHEMATICS", "100", "076"],
        ["BIOLOGY", "100", "076"],
        ["GRAND TOTAL", "500", total],
        *more,
    )


def test_a_total_is_certain_only_when_the_page_agrees_with_it():
    v, c = EXTRACTORS["MARKSHEET"](_marks("352"))  # 61+72+67+76+76
    assert v["marks_obtained"] == 352 and c["marks_obtained"] > 0.85
    # One digit misread: still reported, but never accepted without an officer.
    v, c = EXTRACTORS["MARKSHEET"](_marks("362"))
    assert v["marks_obtained"] == 362
    assert c["marks_obtained"] <= UNCONFIRMED and c["percentage"] <= UNCONFIRMED
    v, c = EXTRACTORS["MARKSHEET"](_marks("362", ["Percentage", "72.40"]))
    assert c["marks_obtained"] > 0.85


def test_an_income_nothing_supports_goes_to_an_officer():
    v, c = EXTRACTORS["INCOME_CERTIFICATE"](
        page("INCOME CERTIFICATE", "annual income of the family 190000")
    )
    assert v["family_income_annual"] == 190000
    assert c["family_income_annual"] <= UNCONFIRMED
    v, c = EXTRACTORS["INCOME_CERTIFICATE"](
        page("INCOME CERTIFICATE", "annual income of the family is Rs. 190000")
    )
    assert c["family_income_annual"] > 0.85
    # A piece of another number under the income label, or a digit lost.
    for text in ("3330", "Rs. 7500"):
        _, c = EXTRACTORS["INCOME_CERTIFICATE"](page(["Annual Income"], [text]))
        assert c["family_income_annual"] <= UNCONFIRMED, text


# ------------------------------------------------------------------ Hindi and Marathi pages


def _hindi_page(monkeypatch, english, hindi, english_conf=0.7):
    """The engines' two readings of one page, without a Devanagari font to draw it."""
    from app.services import ocr_service

    monkeypatch.setattr(ocr_service, "_CACHE", OrderedDict())

    def lines(rows, conf):
        return [
            Segment(t, 40, 60 * i + 40, 40 + 12 * len(t), 60 * i + 70, conf)
            for i, t in enumerate(rows)
        ]

    monkeypatch.setattr(
        ocr_service,
        "_paddle_page",
        lambda im: OcrPage(lines(english, english_conf), "paddle"),
    )
    asked = []

    def tesseract(im, **options):
        asked.append(options)
        return lines(hindi, 0.95)

    monkeypatch.setattr(ocr_service, "_tesseract_segments", tesseract)
    monkeypatch.setattr(
        ocr_service, "_tesseract_languages", lambda: frozenset({"eng", "hin"})
    )
    return asked


@pytest.mark.asyncio
async def test_a_hindi_certificate_is_typed_and_read_but_goes_to_an_officer(monkeypatch):
    _hindi_page(
        monkeypatch,
        ["3TT4 9HTUT 49", "Operator: ASHOK VERMA", "3114 72000"],
        [
            "आय प्रमाण पत्र",
            "प्रमाणित किया जाता है कि आशा वर्मा पुत्री राम वर्मा",
            "की वार्षिक आय रू 72000 है",
        ],
    )
    b64 = _encode(np.full((700, 900, 3), 255, np.uint8))
    assert (await _post("classify", {"image_base64": b64}))[
        "value"
    ] == "INCOME_CERTIFICATE"
    got = await _post(
        "extract", {"image_base64": b64, "document_type": "INCOME_CERTIFICATE"}
    )
    assert got["value"]["applicant_name"] == "आशा वर्मा"
    assert got["value"]["family_income_annual"] == 72000
    assert all(c < 0.85 for c in got["confidence"].values()), got["confidence"]


def test_the_hindi_model_reads_only_pages_in_that_script(monkeypatch):
    from app.services.ocr_service import devanagari_page

    # Each on its own image: readings are remembered per image.
    clear, smudged = (np.full((700, 900), v, np.uint8) for v in (255, 254))
    asked = _hindi_page(monkeypatch, ["INCOME CERTIFICATE"], ["आय"], english_conf=0.95)
    assert devanagari_page(clear) is None and not asked
    asked = _hindi_page(monkeypatch, ["INC0ME CERTIF1CATE"], ["INCOME CERTIFICATE"])
    assert devanagari_page(smudged) is None
    assert asked == [{"lang": "hin+eng", "config": "--psm 4"}]


def test_a_name_half_in_each_script_is_a_misreading():
    assert rules.parse_name("आशा वर्मा") == "आशा वर्मा"
    assert rules.parse_name("Aeta आशा वर्मा") is None


# ------------------------------------------------------------------ passbook, disability, admission


def test_the_account_number_is_the_one_labelled_so():
    v, c = OTHER["BANK_PASSBOOK"](
        page(
            "STATE BANK OF INDIA",
            ["Customer No", "80012345678"],
            ["Account No", "30987654321"],
            ["IFSC", "SBIN0OO1234"],  # letters O for zeros
            ["Customer Name", "ASHA VERMA"],
            ["Mobile", "9876543210"],
        )
    )
    assert v == {
        "bank_account": "SBIN0001234:30987654321",
        "bank_name": "STATE BANK OF INDIA",
        "account_holder_name": "Asha Verma",
    }
    assert c["bank_account"] > 0.85


def test_a_passbook_without_an_account_number_does_not_offer_another_number():
    v, _ = OTHER["BANK_PASSBOOK"](
        page("CANARA BANK", ["Customer ID", "123456789"], ["Toll free", "18004250018"])
    )
    assert v["bank_account"] is None and v["bank_name"] == "CANARA BANK"


@pytest.mark.parametrize(
    "text, code",
    [
        ("IFSC : PUNB0123400", ("PUNB0123400", True)),
        ("5BIN0001234", ("SBIN0001234", True)),
        ("ZZZZ0001234", ("ZZZZ0001234", False)),
        ("INFORMATION", None),
    ],
)
def test_ifsc_codes(text, code):
    assert parse_ifsc(text) == code


def test_a_disability_certificate_in_the_government_form():
    v, c = OTHER["DISABILITY_CERT"](
        page(
            ["Certificate No. DL1234567890", "Date: 04/02/2025"],
            "This is to certify that I have carefully examined",
            "Shri ASHOK VERMA son of Shri RAM VERMA",
            "(A) he is a case of locomotor disability",
            "(B) he has 45% (Forty Five Percent) permanent disability, hearing not affected",
        )
    )
    assert v["applicant_name"] == "Ashok Verma"
    assert v["disability_type"] == "Locomotor Disability"
    assert v["disability_percentage"] == 45 and c["disability_percentage"] > 0.85
    assert v["certificate_number"] == "DL1234567890"
    # Figures and words disagree: an officer looks.
    v, c = OTHER["DISABILITY_CERT"](page("he has 46% (Forty Five Percent) disability"))
    assert v["disability_percentage"] == 46
    assert c["disability_percentage"] <= UNCONFIRMED


def test_the_candidate_of_an_admission_letter_is_not_the_institute():
    v, _ = OTHER["OFFER_LETTER"](
        page(
            "NATIONAL INSTITUTE OF EXAMPLES",
            ["Institute Name", "NATIONAL INSTITUTE OF EXAMPLES"],
            ["Candidate Name", "ASHA VERMA"],
            ["Father's Name", "RAM VERMA"],
        )
    )
    assert v["candidate_name"] == "Asha Verma"


def test_a_fee_notice_is_typed_as_a_fee_paper():
    text = (
        "FEE STRUCTURE 2025-26 for students of all categories. Tuition Fee 45000 "
        "Development Fee 5000 Library Fee 1000 Examination Fee 2000 per semester. "
        "SC/ST students with family income below 250000 pay no tuition fee"
    )
    _, probabilities = score_document_text(text)
    assert max(probabilities, key=probabilities.get) == "FEE_RECEIPT"
