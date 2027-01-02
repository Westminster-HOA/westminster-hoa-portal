# Annual invoice PDF generator

This generator overlays Zoho-derived resident values onto the approved v9
letter master. It preserves the frozen layout, QR code, detachable stub, and
Open Sans remittance addressing.

## Requirements

- macOS with Arial Regular and Arial Bold in the system font directory, or set
  `HOA_ARIAL_FONT` and `HOA_ARIAL_BOLD_FONT` to their font-file paths.
- Python 3.
- Install dependencies with `python -m pip install -r ops/invoicing/generator/requirements.txt`.

## Generate a batch

1. Run `exportAnnualBatchManifest` in Apps Script.
2. Download the private JSON manifest produced by that function.
3. Run:

   `python ops/invoicing/generator/generate_batch.py /path/to/manifest.json --output-dir /path/to/generated-pdfs`

4. Upload the generated PDFs to the Drive folder identified by
   `ANNUAL_PDF_DRIVE_FOLDER_ID` without renaming them.
5. Run `runAnnualBatchPreflight`, then the PostGrid test batch.

The generator refuses missing/invalid fields, duplicate invoice numbers, and
text that does not fit in its approved layout region.
