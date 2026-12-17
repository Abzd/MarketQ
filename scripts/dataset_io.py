"""Shared I/O for the per-trading-day IndexValuation.txt datasets.

Layout (month/day without leading zeros, same as the internal convention)::

    data/2026/12/7/IndexValuation.txt
    SECU_CODE|DT|PE_TTM|PE_LYR|PB_LF|...
    000001.SH|20261207|...
    000300.SH|20261207|...

One folder per trading day, one txt per folder, one row per index. Adding a
new day's data is just dropping a new folder in -- no rebuild, no data copy.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

DELIMITER = "|"
CODE_COL = "SECU_CODE"
DATE_COL = "DT"
FILE_NAME = "IndexValuation.txt"
DATES_INDEX = "dates.txt"
META_FILE = "meta.json"

# (column in the txt header, NeoData source field, internal page key)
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
    if value is None or value == "":
        return ""
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, (int, float)):
        return repr(value)
    return str(value).replace(DELIMITER, " ").replace("\n", " ").replace("\r", " ")


def line(code, date, rec):
    return DELIMITER.join([code, date] + [cell(rec.get(src)) for _, src, _ in COLUMNS])


def daily_dir(date):
    """YYYYMMDD -> data/YYYY/M/D (integers drop leading zeros)."""
    return DATA / date[:4] / str(int(date[4:6])) / str(int(date[6:8]))


def daily_path(date):
    return daily_dir(date) / FILE_NAME


def write_daily(date, recs, code_order, force=False):
    """recs: {code: record}. Returns (path, written?) -- skips existing files by default."""
    p = daily_path(date)
    if p.exists() and not force:
        return p, False
    p.parent.mkdir(parents=True, exist_ok=True)
    order = {c: i for i, c in enumerate(code_order)}
    rows = [line(code, date, recs[code]) for code in sorted(recs, key=lambda c: order.get(c, 999))]
    p.write_text("\n".join([HEADER] + rows) + "\n", encoding="utf-8", newline="")
    return p, True


def all_daily_files():
    files = list(DATA.glob("*/*/*/" + FILE_NAME))
    return sorted(files, key=lambda p: tuple(int(x) for x in p.relative_to(DATA).parts[:3]))


def date_dirs():
    return ["/".join(p.relative_to(DATA).parts[:3]) for p in all_daily_files()]


def write_dates_index():
    dirs = date_dirs()
    (DATA / DATES_INDEX).write_text("\n".join(dirs) + "\n", encoding="utf-8", newline="")
    return len(dirs)


def merged_text():
    """HEADER + all daily data rows, in chronological order (no duplicated headers)."""
    out = [HEADER]
    for p in all_daily_files():
        lines = p.read_text(encoding="utf-8").replace("\r", "").split("\n")
        out.extend(l for l in lines[1:] if l)
    return "\n".join(out) + "\n"


def read_row(text_line):
    p = text_line.split(DELIMITER)
    rec = {"date": p[1]}
    for i, (_, src, _) in enumerate(COLUMNS, start=2):
        v = p[i] if i < len(p) else ""
        rec[src] = float(v) if v else None
    return p[0], rec
