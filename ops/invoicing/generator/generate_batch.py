#!/usr/bin/env python3

import argparse
import json
import os
from pathlib import Path

import pymupdf as fitz


ROOT = Path(__file__).resolve().parent
MASTER = ROOT / "assets" / "approved-master.pdf"
LOGO = ROOT / "assets" / "hoa-logo.png"
OPEN_SANS = ROOT / "assets" / "fonts" / "OpenSans.ttf"
ARIAL_BOLD = Path(
    os.environ.get("HOA_ARIAL_BOLD_FONT", "/System/Library/Fonts/Supplemental/Arial Bold.ttf")
)
ARIAL = Path(os.environ.get("HOA_ARIAL_FONT", "/System/Library/Fonts/Supplemental/Arial.ttf"))
REQUIRED_FIELDS = (
    "invoiceNumber",
    "householdName",
    "propertyAddress",
    "city",
    "state",
    "zip",
    "lotNumber",
    "assessmentYear",
    "invoiceDate",
    "dueDate",
    "annualAssessment",
    "priorYearRate",
    "adjustment",
    "adjustmentPercentage",
    "priorBalance",
    "amountDue",
    "noticeDate",
    "boardApprovalDate",
    "reserveCommunicationDate",
    "declarationReference",
    "hoaName",
    "hoaAddressLine1",
    "hoaCity",
    "hoaState",
    "hoaZip",
)
STUB_SHIFT_Y = 37


def money(value):
    return f"${float(value):,.2f}"


def date_label(value):
    if "-" not in value:
        return str(value)
    year, month, day = (int(part) for part in value.split("-"))
    months = (
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    )
    return f"{months[month - 1]} {day}, {year}"


def short_date(value):
    year, month, day = (int(part) for part in value.split("-"))
    return f"{month:02d}/{day:02d}/{str(year)[-2:]}"


def compact_percent(value):
    number = float(str(value).rstrip("%"))
    return f"{number:g}%"


def compact_address(value):
    return " ".join(
        "DR" if part.upper() == "DRIVE" else part
        for part in str(value).split()
    )


def invoice_filename(invoice_number):
    safe_number = "".join(
        character
        for character in str(invoice_number)
        if character.isalnum() or character in ("-", "_")
    )
    if not safe_number:
        raise ValueError("Invoice number does not contain a safe filename character.")
    return f"Westminster_HOA_Invoice_{safe_number}.pdf"


def validate_invoice(invoice):
    missing = [field for field in REQUIRED_FIELDS if invoice.get(field) in (None, "")]
    if missing:
        raise ValueError(
            f"Invoice {invoice.get('invoiceNumber', '<unknown>')} is missing: "
            + ", ".join(missing)
        )
    for field in ("annualAssessment", "priorYearRate", "adjustment", "priorBalance", "amountDue"):
        float(invoice[field])
    date_label(invoice["invoiceDate"])
    date_label(invoice["dueDate"])
    date_label(invoice["noticeDate"])
    date_label(invoice["boardApprovalDate"])


def insert_textbox(page, bounds, text, size, font, lineheight=1, align=fitz.TEXT_ALIGN_LEFT):
    font_file = (
        ARIAL_BOLD
        if font == "ArialBold"
        else ARIAL
        if font == "Arial"
        else OPEN_SANS
        if font == "OpenSans"
        else None
    )
    rect = fitz.Rect(*bounds) + fitz.Rect(1, 1, -1, -1)
    result = page.insert_textbox(
        rect,
        text,
        fontsize=size,
        fontname=font,
        fontfile=str(font_file) if font_file else None,
        color=(0, 0, 0),
        align=align,
        lineheight=lineheight,
    )
    if result < 0:
        raise RuntimeError(f"Text did not fit: {text[:80]!r}: {result}")


def render_invoice(invoice, output_path):
    validate_invoice(invoice)
    for path in (MASTER, LOGO, OPEN_SANS, ARIAL, ARIAL_BOLD):
        if not path.exists():
            raise FileNotFoundError(f"Required PDF asset is missing: {path}")

    year = str(invoice["assessmentYear"])
    household = str(invoice["householdName"])
    address = str(invoice["propertyAddress"])
    lot = str(invoice["lotNumber"])
    invoice_number = str(invoice["invoiceNumber"])
    due_short = short_date(invoice["dueDate"])
    due_long = date_label(invoice["dueDate"])
    notice_long = date_label(invoice["noticeDate"])
    approval_long = date_label(invoice["boardApprovalDate"])
    city_state_zip = f"{invoice['city']}, {invoice['state']} {invoice['zip']}"

    def shift_stub(bounds):
        x0, y0, x1, y1 = bounds
        return (x0, y0 + STUB_SHIFT_Y, x1, y1 + STUB_SHIFT_Y)

    items = [
        ((440, 105, 588, 124), f"Invoice {invoice_number}", 13, "ArialBold", 1, fitz.TEXT_ALIGN_RIGHT),
        ((388, 128, 455, 140.5), "ASSESSMENT PERIOD", 5.5, "helv", 1, fitz.TEXT_ALIGN_LEFT),
        ((458, 128, 586, 140.5), f"JAN 1, {year} - DEC 31, {year}", 5.5, "helv", 1, fitz.TEXT_ALIGN_LEFT),
        ((388, 141.5, 455, 154), "PROPERTY / LOT", 5.5, "helv", 1, fitz.TEXT_ALIGN_LEFT),
        ((458, 141.5, 586, 154), f"{address.upper()} (LOT {lot})", 5.3, "helv", 1, fitz.TEXT_ALIGN_LEFT),
        ((363, 168, 590, 188), f"Amount due by {due_short}: {money(invoice['amountDue'])}", 13, "ArialBold", 1, fitz.TEXT_ALIGN_RIGHT),
        ((20, 235.5, 337, 251.5), f"{year} ANNUAL ASSESSMENT & PAYMENT TERMS", 10.2, "ArialBold", 1, fitz.TEXT_ALIGN_LEFT),
        ((18, 261, 337, 274), f"Dear {household},", 8.0, "Arial", 1, fitz.TEXT_ALIGN_LEFT),
        ((18, 278, 337, 337), f"Annual Homeowners Association (HOA) dues are assessed each calendar year (January 1 through December 31) for every property in Westminster at Crabapple pursuant to the Association's Declaration of Covenants, Conditions, and Restrictions and Bylaws.", 8.0, "Arial", 1.5, fitz.TEXT_ALIGN_LEFT),
        ((18, 325, 337, 337), "Assessment Disclosures & Budget Allocation:", 8.0, "ArialBold", 1, fitz.TEXT_ALIGN_LEFT),
        ((18, 335, 337, 438), f"A portion of the {year} annual assessment funds the Operating Account for common-area maintenance, landscaping, utilities, and general operations. The remaining portion funds the Capital Reserve Account. The full {compact_percent(invoice['adjustmentPercentage'])} increase is allocated to the Capital Reserve Account toward the Capital Reserve Analysis target, as communicated {date_label(invoice['reserveCommunicationDate'])}. Pursuant to {invoice['declarationReference']}, the Board approved the {year} annual budget and assessment of {money(invoice['annualAssessment'])} on {approval_long}. The prior-year assessment was {money(invoice['priorYearRate'])}, an increase of {money(invoice['adjustment'])} ({compact_percent(invoice['adjustmentPercentage'])}). The {year} budget summary will be published in the Association data room and member portal.", 8.0, "Arial", 1.5, fitz.TEXT_ALIGN_LEFT),
        ((18, 435, 337, 447), "Payment Terms & Delinquency Policy:", 8.0, "ArialBold", 1, fitz.TEXT_ALIGN_LEFT),
        ((18, 445, 337, 505), f"The {year} dues for {address} (Lot {lot}) are due {due_long}. Unpaid assessments are subject to a late fee equal to the greater of $10 or 10% of the amount unpaid, plus interest at 10% per annum from the due date, and collection remedies and costs under Sections 4.8 and 8.4 of the Declaration. Notice date: {notice_long}.", 8.0, "Arial", 1.5, fitz.TEXT_ALIGN_LEFT),
        ((357, 261.5, 507, 274.8), "Prior Year Annual Assessment", 7.7, "helv", 1, fitz.TEXT_ALIGN_LEFT),
        ((509, 261.5, 585, 274.8), money(invoice["priorYearRate"]), 7.7, "helv", 1, fitz.TEXT_ALIGN_LEFT),
        ((357, 276.9, 507, 290.2), f"{year} Annual Dues Adjustment", 7.7, "helv", 1, fitz.TEXT_ALIGN_LEFT),
        ((509, 276.9, 585, 290.2), money(invoice["adjustment"]), 7.7, "helv", 1, fitz.TEXT_ALIGN_LEFT),
        ((357, 292.3, 507, 305.6), f"{year} Annual Assessment", 7.7, "helv", 1, fitz.TEXT_ALIGN_LEFT),
        ((509, 292.3, 585, 305.6), money(invoice["annualAssessment"]), 7.7, "helv", 1, fitz.TEXT_ALIGN_LEFT),
        ((357, 307.7, 507, 321.0), "Prior Balance / Late Fees", 7.7, "helv", 1, fitz.TEXT_ALIGN_LEFT),
        ((509, 307.7, 585, 321.0), money(invoice["priorBalance"]), 7.7, "helv", 1, fitz.TEXT_ALIGN_LEFT),
        ((357, 324.2, 507, 337.9), f"Amount due by {due_short}", 7.7, "ArialBold", 1, fitz.TEXT_ALIGN_LEFT),
        ((509, 324.2, 585, 337.9), money(invoice["amountDue"]), 7.7, "ArialBold", 1, fitz.TEXT_ALIGN_LEFT),
        ((356, 350.5, 588, 363.5), "Electronic Payment Option (Zelle):", 7.7, "ArialBold", 1, fitz.TEXT_ALIGN_LEFT),
        ((356, 365, 588, 410), f"•  You may remit payment electronically via Zelle to\n    treasurer@westminsterhoa.com.\n•  Please include lot number {lot} in the Zelle memo field.", 7.7, "Arial", 1.25, fitz.TEXT_ALIGN_LEFT),
        ((180, 565, 432, 578), "DETACH BOTTOM PORTION AND RETURN IF PAYING BY CHECK", 5.5, "ArialBold", 1, fitz.TEXT_ALIGN_CENTER),
        (shift_stub((348, 550, 500, 636)), f"{household.upper()}\n{address.upper()}\n{city_state_zip.upper()}\nINVOICE: {invoice_number}\nLOT NUMBER: {lot}", 9.0, "OpenSans", 1.42, fitz.TEXT_ALIGN_LEFT),
        (shift_stub((27, 635, 337, 658)), "Annual Assessment Payment", 10.2, "ArialBold", 1, fitz.TEXT_ALIGN_LEFT),
        (shift_stub((350, 635, 588, 681)), f"•  Make your check payable to Westminster at Crabapple\n    Homeowners Association Inc.\n•  Please include lot number {lot} in the check memo field.", 7.7, "Arial", 1.2, fitz.TEXT_ALIGN_LEFT),
        (shift_stub((31, 666, 348, 712)), f"{invoice['hoaName'].upper()}\n{compact_address(invoice['hoaAddressLine1']).upper()}\n{invoice['hoaCity'].upper()}, {invoice['hoaState'].upper()} {invoice['hoaZip']}", 9.0, "OpenSans", 1.42, fitz.TEXT_ALIGN_LEFT),
    ]

    doc = fitz.open(MASTER)
    try:
        page = doc[0]
        for bounds, *_ in items:
            page.add_redact_annot(fitz.Rect(*bounds), fill=(1, 1, 1))
        page.add_redact_annot(fitz.Rect(17, 257, 339, 510), fill=(1, 1, 1))
        page.add_redact_annot(fitz.Rect(350, 347, 590, 415), fill=(1, 1, 1))
        page.add_redact_annot(fitz.Rect(17, 516, 595, 536), fill=(1, 1, 1))
        for bounds in (
            (330.5, 126.7, 587.5, 156),
            (520.5, 17.5, 589, 80.5),
            (17, 548, 85.5, 611.5),
            (483.5, 681, 556, 714),
            (350, 681, 480, 714),
        ):
            page.add_redact_annot(fitz.Rect(*bounds), fill=(1, 1, 1))
        page.add_redact_annot(fitz.Rect(0, 540, 612, 720), fill=(1, 1, 1))
        page.apply_redactions(images=fitz.PDF_REDACT_IMAGE_NONE)

        cut_line_y = 558
        x = 18
        while x < 594:
            page.draw_line(
                (x, cut_line_y),
                (min(x + 4, 594), cut_line_y),
                color=(0, 0, 0),
                width=0.72,
            )
            x += 7
        page.draw_line((385, 127.5), (587, 127.5), color=(0, 0, 0), width=0.8)
        page.draw_line((385, 141), (587, 141), color=(0, 0, 0), width=0.8)
        page.draw_line((385, 155), (587, 155), color=(0, 0, 0), width=0.8)
        page.insert_image(fitz.Rect(522, 19, 587.25, 78.8), filename=str(LOGO), keep_proportion=True)
        page.insert_image(fitz.Rect(18, 549.2 + STUB_SHIFT_Y, 84, 609.6 + STUB_SHIFT_Y), filename=str(LOGO), keep_proportion=True)

        gray = (0.937255, 0.937255, 0.937255)
        for y0, y1 in ((260.4, 275.28), (275.76, 290.64), (291.12, 306), (306.48, 321.36), (322.8, 338.4)):
            page.draw_rect(fitz.Rect(356.4, y0, 588, y1), color=None, fill=gray, overlay=True)
        page.draw_line((587.5, 260.4), (587.5, 338.4), color=gray, width=1.0)
        for y in (275.28, 290.64, 306, 321.36):
            page.draw_line((356.4, y), (586.8, y), color=(0.733, 0.733, 0.733), width=0.48)
        for y in (259, 321.8, 339.2):
            page.draw_line((356.4, y), (586.8, y), color=(0, 0, 0), width=1.44)

        for bounds, text, size, font, lineheight, align in items:
            insert_textbox(page, bounds, text, size, font, lineheight, align)

        amount_box = fitz.Rect(485.04, 682.32 + STUB_SHIFT_Y, 554.64, 712.8 + STUB_SHIFT_Y)
        amount_font = fitz.Font(fontfile=str(ARIAL_BOLD))
        amount_text = money(invoice["amountDue"])
        amount_size = 9.5
        amount_width = amount_font.text_length(amount_text, fontsize=amount_size)
        amount_x = (amount_box.x0 + amount_box.x1 - amount_width) / 2
        amount_baseline = (amount_box.y0 + amount_box.y1) / 2
        amount_baseline += (amount_font.ascender + amount_font.descender) * amount_size / 2
        page.insert_text(
            (355, amount_baseline),
            f"Amount due by {due_short}",
            fontsize=amount_size,
            fontname="ArialBold",
            fontfile=str(ARIAL_BOLD),
            color=(0, 0, 0),
            overlay=True,
        )
        page.insert_text(
            (amount_x, amount_baseline),
            amount_text,
            fontsize=amount_size,
            fontname="ArialBold",
            fontfile=str(ARIAL_BOLD),
            color=(0, 0, 0),
            overlay=True,
        )
        page.draw_rect(amount_box, color=(0, 0, 0), width=2.16, overlay=True)

        output_path.parent.mkdir(parents=True, exist_ok=True)
        doc.save(output_path, garbage=4, deflate=True)
    finally:
        doc.close()


def generate_batch(manifest_path, output_dir):
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    invoices = manifest.get("invoices")
    if not isinstance(invoices, list) or not invoices:
        raise ValueError("Manifest must contain a non-empty invoices array.")

    invoice_numbers = [str(invoice.get("invoiceNumber", "")) for invoice in invoices]
    if len(set(invoice_numbers)) != len(invoice_numbers):
        raise ValueError("Manifest contains duplicate invoice numbers.")

    outputs = []
    for invoice in invoices:
        filename = invoice_filename(invoice.get("invoiceNumber", ""))
        output_path = output_dir / filename
        render_invoice(invoice, output_path)
        outputs.append(output_path)
    return outputs


def main():
    parser = argparse.ArgumentParser(description="Generate the approved HOA invoice PDF batch.")
    parser.add_argument("manifest", type=Path, help="JSON manifest exported by Apps Script.")
    parser.add_argument("--output-dir", type=Path, default=Path("output"), help="PDF output directory.")
    args = parser.parse_args()
    outputs = generate_batch(args.manifest.resolve(), args.output_dir.resolve())
    print(json.dumps({"generated": len(outputs), "files": [str(path) for path in outputs]}))


if __name__ == "__main__":
    main()
