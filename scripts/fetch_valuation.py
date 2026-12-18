"""Fetch index valuation history from NeoData MCP into daily pipe-delimited txt files.

Output: data/YYYY/M/D/IndexValuation.txt, one folder per trading day, one row per index.
Incremental: existing rows are never touched; missing (code, date) rows are merged in.
The index pool comes from config/indices.json, so adding an index there and running
this script backfills its history into the existing daily folders.

Credentials are read from CODEBUDDY_MCP_CONFIG (never hard-coded into the repo).
Usage:
  python scripts/fetch_valuation.py                       # all indices, up to today
  python scripts/fetch_valuation.py --codes 000688.SH --end 20261216
  python scripts/fetch_valuation.py --force               # refresh fetched rows in place
"""
import argparse
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import dataset_io as io

START_YEAR = 2005
MAX_CODES = 10  # NeoData valuation limit per request

KEEP = [
    "date", "pe_ttm", "pe_lyr", "pb_lf", "pb_mrq",
    "pe_percentile_5y", "pb_percentile_5y",
    "dividend_yield_ttm", "risk_premium",
    "pe_ttm_ex_neg", "pb_lf_ex_neg",
    "constituent_count", "loss_constituent_count",
    "total_market_cap", "float_market_cap",
]


def windows(end):
    """2-year segments from START_YEAR to end; keeps each response under 500 rows/index."""
    out, y = [], START_YEAR
    last = int(end[:4])
    while y <= last:
        a, b = f"{y}0101", f"{y + 1}1231"
        if b >= end:
            b = end
        out.append((a, b))
        if b == end:
            break
        y += 2
    return out


def client():
    cfg = json.loads(os.environ["CODEBUDDY_MCP_CONFIG"])["mcpServers"]["neodata"]
    url = cfg["url"]
    headers = dict(cfg["headers"])
    headers.update({"Content-Type": "application/json",
                    "Accept": "application/json, text/event-stream"})

    def post(payload, sid=None):
        h = dict(headers)
        if sid:
            h["Mcp-Session-Id"] = sid
        req = urllib.request.Request(url, data=json.dumps(payload).encode(),
                                     headers=h, method="POST")
        with urllib.request.urlopen(req, timeout=180) as r:
            return r.headers, r.read().decode("utf-8", "replace")

    def parse(raw):
        msgs = []
        for line in raw.splitlines():
            if line.startswith("data:"):
                try:
                    msgs.append(json.loads(line[5:].strip()))
                except Exception:
                    pass
        if not msgs:
            try:
                msgs.append(json.loads(raw))
            except Exception:
                pass
        return msgs

    hdrs, raw = post({"jsonrpc": "2.0", "id": 1, "method": "initialize",
                      "params": {"protocolVersion": "2024-11-05", "capabilities": {},
                                 "clientInfo": {"name": "marketq", "version": "1.0"}}})
    sid = hdrs.get("Mcp-Session-Id")
    post({"jsonrpc": "2.0", "method": "notifications/initialized"}, sid)

    def call(arguments, retry=2):
        payload = {"jsonrpc": "2.0", "id": 99, "method": "tools/call",
                   "params": {"name": "valuation", "arguments": arguments}}
        for attempt in range(retry + 1):
            try:
                _, raw = post(payload, sid)
                for m in parse(raw):
                    if "error" in m:
                        raise RuntimeError(m["error"])
                    if "result" in m:
                        content = m["result"].get("content", [])
                        if content and content[0].get("type") == "text":
                            return json.loads(content[0]["text"])
                return {"result": []}
            except Exception as e:
                if attempt == retry:
                    raise
                print("  retry after:", str(e)[:120], flush=True)
                time.sleep(1.5)
        return {"result": []}

    return call


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="refresh fetched rows in place")
    ap.add_argument("--codes", default="", help="comma-separated subset of config/indices.json")
    ap.add_argument("--end", default=time.strftime("%Y%m%d"), help="last date YYYYMMDD (default: today)")
    args = ap.parse_args()

    pool = io.code_order()
    codes = [c.strip() for c in args.codes.split(",")] if args.codes else list(pool)
    bad = [c for c in codes if c not in pool]
    if bad:
        ap.error("codes not in config/indices.json: " + ",".join(bad))
    if len(codes) > MAX_CODES:
        ap.error(f"NeoData accepts at most {MAX_CODES} codes per request")
    wins = windows(args.end)
    call = client()
    buckets = {c: {} for c in codes}

    meta_path = io.DATA / io.META_FILE
    prev = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    snapshots = dict(prev.get("snapshot", {}))

    for i, (start, end) in enumerate(wins, 1):
        print(f"[{i:2d}/{len(wins)}] {start}-{end} ", end="", flush=True)
        resp = call({"code": ",".join(codes), "start_date": start,
                     "end_date": end, "limit": 500})
        rows = resp.get("result", [])
        counts = []
        for item in rows:
            code = item.get("code")
            if code not in buckets:
                continue
            hist = item.get("history") or []
            counts.append(f"{code}:{len(hist)}")
            for r in hist:
                d = r.get("date")
                if d:
                    buckets[code][d] = {k: r.get(k) for k in KEEP}
            if item.get("realtime_date"):
                snapshots[code] = {
                    "code": code,
                    "name": item.get("name"),
                    "realtime_date": item.get("realtime_date"),
                    "realtime_pe_ttm": item.get("realtime_pe_ttm"),
                    "pe_percentile_5y": item.get("pe_percentile_5y"),
                    "valuation_zone_pe": item.get("valuation_zone_pe"),
                    "valuation_level_10y": item.get("valuation_level_10y"),
                    "total_market_cap": item.get("total_market_cap"),
                    "float_market_cap": item.get("float_market_cap"),
                }
        print(" ".join(counts), flush=True)

    meta = {"source": "NeoData valuation (股票数据库/估值查询)",
            "fetched_at": time.strftime("%Y-%m-%d %H:%M:%S"),
            "window_start": wins[0][0], "window_end": wins[-1][1],
            "index_pool": pool, "last_fetch_codes": codes, "fields": KEEP,
            "note": "指数与板块PE按全部成分股整体法计算(含亏损股); pe_ttm_ex_neg 为剔除负值口径; 近10年水位为最新值不随日期变化"}
    io.DATA.mkdir(exist_ok=True)
    meta_path.write_text(json.dumps({"meta": meta, "snapshot": snapshots},
                                    ensure_ascii=False, indent=2), encoding="utf-8")

    by_date = {}
    for code, recs in buckets.items():
        for date, rec in recs.items():
            by_date.setdefault(date, {})[code] = rec
    new_days, rows_written = 0, 0
    for date in sorted(by_date):
        existed = io.daily_path(date).exists()
        _, n = io.merge_daily(date, by_date[date], pool, overwrite=args.force)
        new_days += int(not existed)
        rows_written += n
    for code, recs in buckets.items():
        ds = sorted(recs)
        print(f"  {code}: {len(ds)} rows  {ds[0] if ds else '-'} -> {ds[-1] if ds else '-'}")
    dirs = io.write_dates_index()
    print(f"daily folders: {dirs}, new folders: {new_days}, rows written: {rows_written}, "
          f"fetched rows: {sum(len(v) for v in buckets.values())}")


if __name__ == "__main__":
    sys.exit(main())
