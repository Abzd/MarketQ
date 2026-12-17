"""Shared I/O for the pipe-delimited IndexValuation.txt dataset.

Storage layout (mirrors the internal `rs_data/YYYY/M/D/` convention)::

    rs_data/2026/12/17/IndexValuation.txt
    SECU_CODE|DT|PE_TTM|PE_LYR|PB_LF|...
    000001.SH|20050104|21.29|29.23|2.03|...

One archive folder per fetch date; one txt file holds every index and every
trading day used by MarketQ. DT is YYYYMMDD, empty cells mean "no data".
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RS_DATA = ROOT / "rs_data"

DELIMITER = "|"
CODE_COL = "SECU_CODE"
DATE_COL = "DT"
FILE_NAME = "IndexValuation.txt"
WRAPPER_NAME = "IndexValuation.js"
META_NAME = "IndexValuation.meta.json"

# (column name in the txt header, source field in the NeoData record, internal key)
COLUMNS = [
    ("PE_TTM", "pe_ttm", "pe"),
    ("PE_LYR", "pe_lyr", "pe_lyr"),
    ("PB_LF", "pb_lf", "pb"),
    ("PB_MRQ", "pb_mrq", "pb_mrq"),
    ("PE_PERCENTILE_5Y", "pe_percentile_5y", "pe_pct"),
    ("PB_PERCENTILE_5Y", "pb_percentile_5y", "pb_pct"),
    ("DIVIDEND_YIELD_TTM", "dividend_yield_ttm", "dy"),
    ("RISK_PREMIUM", "risk_premium", "rp"),
    ("PE_TTM_EX_NEG", "pe_ttm_ex_neg", "pe_ex"),
    ("PB_LF_EX_NEG", "pb_lf_ex_neg", "pb_ex"),
    ("CONSTITUENT_COUNT", "constituent_count", "n"),
    ("LOSS_CONSTITUENT_COUNT", "loss_constituent_count", "loss"),
    ("TOTAL_MARKET_CAP", "total_market_cap", "cap"),
    ("FLOAT_MARKET_CAP", "float_market_cap", "float_cap"),
]
HEADER = DELIMITER.join([CODE_COL, DATE_COL] + [c[0] for c in COLUMNS])


def cell(value):
    """Render one value exactly as it should appear between two pipes."""
    if value is None or value == "":
        return ""
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, (int, float)):
        return repr(value)
    return str(value).replace(DELIMITER, " ").replace("\n", " ").replace("\r", " ")


def line(code, date, rec):
    return DELIMITER.join([code, date] + [cell(rec.get(src)) for _, src, _ in COLUMNS])


def archive_dir(as_of=None):
    """rs_data/YYYY/M/D, month and day without leading zeros (same as source layout)."""
    if as_of is None:
        import time
        as_of = time.strftime("%Y-%m-%d")
    y, m, d = as_of.split("-")
    return RS_DATA / y / str(int(m)) / str(int(d))


def write_dataset(buckets, folder, code_order):
    """buckets: {code: {YYYYMMDD: record}} -> folder/IndexValuation.txt"""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    by_date = {}
    for code, recs in buckets.items():
        for date, rec in recs.items():
            by_date.setdefault(date, {})[code] = rec
    order = {c: i for i, c in enumerate(code_order)}
    lines = [HEADER]
    for date in sorted(by_date):
        for code in sorted(by_date[date], key=lambda c: order.get(c, 999)):
            lines.append(line(code, date, by_date[date][code]))
    path = folder / FILE_NAME
    path.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="")
    return path, len(lines) - 1


def write_wrapper(folder):
    """Mechanical file:// adapter: exposes the txt as a JS string, no data duplication."""
    folder = Path(folder)
    text = (folder / FILE_NAME).read_text(encoding="utf-8")
    out = "window.MQ_INDEX_VALUATION_TXT = " + json.dumps(text, ensure_ascii=False) + ";\n"
    (folder / WRAPPER_NAME).write_text(out, encoding="utf-8", newline="")
    return folder / WRAPPER_NAME


def read_dataset(folder):
    """Parse back into {code: {date: {src_field: value}}} for verification."""
    folder = Path(folder)
    lines = (folder / FILE_NAME).read_text(encoding="utf-8").splitlines()
    head = lines[0].split(DELIMITER)
    pos = {h: i for i, h in enumerate(head)}
    out = {}
    for raw in lines[1:]:
        if not raw:
            continue
        p = raw.split(DELIMITER)
        rec = {"date": p[pos[DATE_COL]]}
        for col, src, _ in COLUMNS:
            v = p[pos[col]] if pos[col] < len(p) else ""
            rec[src] = float(v) if v not in ("", None) else None
        out.setdefault(p[pos[CODE_COL]], {})[rec["date"]] = rec
    return out
