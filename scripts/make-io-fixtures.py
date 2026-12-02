#!/usr/bin/env python3
"""
Builds the legacy-format test files in src/lib/io/__tests__/fixtures/.

Needs LibreOffice (soffice) and the Python packages openpyxl and xlrd:

    python3 -m venv .venv && .venv/bin/pip install openpyxl xlrd
    .venv/bin/python scripts/make-io-fixtures.py

What it does:
1. Writes source.xlsx with openpyxl: metadata rows above a header, Unicode, formulas,
   dates in several formats, booleans, negatives, percentages, more than 8 KB of
   distinct strings (so BIFF8 splits the shared-string table into CONTINUE records),
   long strings, an empty sheet and a hidden sheet.
2. Converts it with LibreOffice to .xls (BIFF8, "MS Excel 97") and .ods.
   (LibreOffice 24 can no longer write BIFF5; the BIFF5 path and record types LibreOffice
   never writes, such as LABEL and BOOLERR, are covered by hand-built files in io-legacy.test.ts.)
3. Reads the .xls back with xlrd, an independent and mature reader, and writes what it
   sees to expected.json. The TypeScript readers must agree with it cell by cell.

The generated files are committed, so CI needs neither LibreOffice nor Python.
"""
import datetime as dt
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import openpyxl
import xlrd

OUT = Path(__file__).resolve().parent.parent / "src" / "lib" / "io" / "__tests__" / "fixtures"


def build_source(path: Path) -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Invoices"
    ws.append(["Statement of invoices"])
    ws.append(["Period: April 2026"])
    ws.append(["Invoice No", "Customer", "Invoice Date", "Amount", "Paid", "Double", "Label", "Share"])
    rows = [
        ["INV-1001", "Acme Traders Pvt Ltd", dt.datetime(2026, 4, 1), 10000, True],
        ["INV-1002", "Café Ünïcode & Söhne", dt.datetime(2026, 4, 2), 1234.56, False],
        ["INV-1003", "M/s Ganesh & Co", dt.datetime(2026, 4, 3), -50.25, None],
        ["INV-1004", "日本語の顧客", dt.datetime(2026, 4, 30, 13, 45), 0.1 + 0.2, True],
        ["INV-1005", "", None, 1e15, None],
        [1006, "Numeric id", dt.datetime(2025, 12, 31), 7, False],
    ]
    for i, r in enumerate(rows):
        n = 4 + i
        ws.append(r + [f"=D{n}*2", f'="L-"&A{n}', 0.25 * (i + 1)])
        ws.cell(row=n, column=3).number_format = "dd/mm/yyyy"
        ws.cell(row=n, column=4).number_format = "#,##0.00"
        ws.cell(row=n, column=8).number_format = "0%"
    ws.cell(row=7, column=3).number_format = "yyyy-mm-dd hh:mm"

    dates = wb.create_sheet("Dates")
    dates.append(["Format", "Value"])
    for fmt in ["yyyy-mm-dd", "d-mmm-yy", "mm/dd/yyyy", "dd.mm.yyyy", "mmmm d, yyyy", '[$-409]d-mmm-yyyy;@']:
        dates.append([fmt, dt.datetime(2026, 3, 9)])
        dates.cell(row=dates.max_row, column=2).number_format = fmt
    dates.append(["0.00 \"days\"", 12.5])
    dates.cell(row=dates.max_row, column=2).number_format = '0.00 "days"'

    long = wb.create_sheet("Long")
    long.append(["Ref", "Narration", "Amount", "Int"])
    for i in range(1000):
        narration = f"NEFT CR-HDFC{i:07d}-PARTY {i} ಕನ್ನಡ" if i % 7 == 0 else f"UPI/{600000000000 + i}/PAYER NUMBER {i}"
        long.append([f"R{i:05d}", narration, round(i * 13.37 - 400, 2), i * 1000])
    long.append(["R-LONG", "x" * 9000 + "END", 1.5, 2])

    wb.create_sheet("Empty")
    hidden = wb.create_sheet("Hidden")
    hidden.append(["Secret", "Value"])
    hidden.append(["a", 1])
    hidden.sheet_state = "hidden"
    wb.save(path)


def convert(src: Path, fmt: str, out_dir: Path) -> Path:
    subprocess.run(
        ["soffice", "--headless", "--calc", "--convert-to", fmt, "--outdir", str(out_dir), str(src)],
        check=True,
        capture_output=True,
    )
    ext = fmt.split(":")[0]
    return out_dir / (src.stem + "." + ext)


def cell_json(book: xlrd.Book, c: xlrd.sheet.Cell):
    if c.ctype in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK, xlrd.XL_CELL_ERROR):
        return None
    if c.ctype == xlrd.XL_CELL_TEXT:
        return c.value if c.value != "" else None
    if c.ctype == xlrd.XL_CELL_BOOLEAN:
        return bool(c.value)
    if c.ctype == xlrd.XL_CELL_DATE:
        d = xlrd.xldate_as_datetime(c.value, book.datemode)
        return {"date": d.isoformat()}
    return c.value


def expected_from_xls(path: Path):
    book = xlrd.open_workbook(str(path), formatting_info=True)
    sheets = []
    for sh in book.sheets():
        rows = [[cell_json(book, sh.cell(r, c)) for c in range(sh.ncols)] for r in range(sh.nrows)]
        while rows and all(v is None for v in rows[-1]):
            rows.pop()
        sheets.append({"name": sh.name, "rows": rows})
    return {"datemode": book.datemode, "sheets": sheets}


def main() -> None:
    if not shutil.which("soffice"):
        sys.exit("LibreOffice (soffice) is required.")
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmpd = Path(tmp)
        src = tmpd / "workbook.xlsx"
        build_source(src)
        xls = convert(src, 'xls:MS Excel 97', tmpd)
        shutil.copy(xls, OUT / "workbook.xls")
        ods = convert(src, "ods", tmpd)
        shutil.copy(ods, OUT / "workbook.ods")
        expected = expected_from_xls(OUT / "workbook.xls")
        (OUT / "workbook.expected.json").write_text(json.dumps(expected, ensure_ascii=False, indent=1) + "\n")
    for f in sorted(OUT.iterdir()):
        print(f"{f.name}: {f.stat().st_size} bytes")


if __name__ == "__main__":
    main()
