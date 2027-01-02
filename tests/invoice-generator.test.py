import importlib.util
import tempfile
import unittest
from pathlib import Path

import pymupdf


SCRIPT = Path("ops/invoicing/generator/generate_batch.py")
SPEC = importlib.util.spec_from_file_location("invoice_generator", SCRIPT)
GENERATOR = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(GENERATOR)


class InvoiceGeneratorTests(unittest.TestCase):
    def setUp(self):
        self.invoice = {
            "invoiceNumber": "INV-20270001",
            "householdName": "Alex and Casey Morgan",
            "propertyAddress": "1234 Example Lane",
            "city": "Alpharetta",
            "state": "GA",
            "zip": "30004-6732",
            "lotNumber": "37",
            "assessmentYear": "2027",
            "invoiceDate": "2027-01-15",
            "dueDate": "2027-03-15",
            "annualAssessment": "968.00",
            "priorYearRate": "880.00",
            "adjustment": "88.00",
            "adjustmentPercentage": "10.0%",
            "priorBalance": "0.00",
            "amountDue": "968.00",
            "noticeDate": "January 15, 2027",
            "boardApprovalDate": "January 1, 2027",
            "reserveCommunicationDate": "August 21, 2026",
            "declarationReference": "Sections 4.4.2 and 4.6.1 of the Declaration",
            "hoaName": "Westminster at Crabapple Homeowners Association Inc.",
            "hoaAddressLine1": "1005 Cathedral Drive",
            "hoaCity": "Alpharetta",
            "hoaState": "GA",
            "hoaZip": "30004-6728",
        }

    def test_generates_one_page_pdf_with_dynamic_resident_values(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / GENERATOR.invoice_filename(self.invoice["invoiceNumber"])
            GENERATOR.render_invoice(self.invoice, output)
            document = pymupdf.open(output)
            self.assertEqual(document.page_count, 1)
            text = document[0].get_text()
            normalized = text.replace("\u00a0", " ").replace("\u00ad", "")
            self.assertIn("INV-20270001", normalized)
            self.assertIn("ALEX AND CASEY MORGAN", normalized)
            self.assertIn("LOT NUMBER: 37", normalized)
            self.assertIn("The 2027 dues for 1234 Example Lane", normalized)
            self.assertIn("Capital Reserve Analysis", normalized)
            self.assertIn("August 21, 2026", normalized)
            self.assertIn("Sections 4.8 and 8.4", normalized)
            self.assertIn("Please include lot number 37 in the Zelle memo field.", normalized)
            self.assertIn("Please include lot number 37 in the check memo field.", normalized)
            self.assertNotIn("invoice number and lot number in the", normalized.lower())
            detach = document[0].search_for(
                "DETACH BOTTOM PORTION AND RETURN IF PAYING BY CHECK"
            )
            self.assertTrue(detach)
            self.assertGreater(detach[0].y0, 565)
            cut_line_drawings = [
                drawing
                for drawing in document[0].get_drawings()
                if any(
                    abs(point.y - 558) < 0.1
                    for item in drawing.get("items", [])
                    for point in item[1:]
                    if hasattr(point, "y")
                )
            ]
            self.assertGreater(len(cut_line_drawings), 20)
            document.close()

    def test_stub_values_are_replaced_for_each_resident(self):
        invoice = dict(self.invoice)
        invoice.update({
            "invoiceNumber": "INV-20270002",
            "householdName": "Thomas Anzalone",
            "propertyAddress": "5065 Jonquilla Drive",
            "lotNumber": "69",
        })
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / GENERATOR.invoice_filename(invoice["invoiceNumber"])
            GENERATOR.render_invoice(invoice, output)
            with pymupdf.open(output) as document:
                text = document[0].get_text().replace("\u00a0", " ")
            self.assertIn("THOMAS ANZALONE", text)
            self.assertIn("5065 JONQUILLA DRIVE", text)
            self.assertIn("INV-20270002", text)
            self.assertIn("LOT NUMBER: 69", text)
            self.assertNotIn("ALEX AND CASEY", text)
            self.assertNotIn("1234 EXAMPLE", text)

    def test_rejects_missing_fields_before_writing_pdf(self):
        invoice = dict(self.invoice)
        invoice["lotNumber"] = ""
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(ValueError, "lotNumber"):
                GENERATOR.render_invoice(invoice, Path(directory) / "invoice.pdf")

    def test_rejects_duplicate_invoice_numbers_in_manifest(self):
        with tempfile.TemporaryDirectory() as directory:
            manifest = Path(directory) / "manifest.json"
            manifest.write_text(
                '{"invoices": [' + __import__("json").dumps(self.invoice) + ","
                + __import__("json").dumps(self.invoice) + "]}"
            )
            with self.assertRaisesRegex(ValueError, "duplicate invoice numbers"):
                GENERATOR.generate_batch(manifest, Path(directory) / "output")


if __name__ == "__main__":
    unittest.main()
