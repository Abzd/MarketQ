"""Build a compact, file:// friendly data bundle from the fetched JSON files."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CONFIG = ROOT / "config"

FIELDS = [
    ("pe", "pe_ttm"), ("pb", "pb_lf"),
    ("pe_pct", "pe_percentile_5y"), ("pb_pct", "pb_percentile_5y"),
    ("dy", "dividend_yield_ttm"), ("rp", "risk_premium"),
    ("pe_ex", "pe_ttm_ex_neg"), ("cap", "total_market_cap"),
    ("n", "constituent_count"), ("loss", "loss_constituent_count"),
]

def main():
    series = {}
    for p in sorted((DATA / "series").glob("*.json")):
        d = json.loads(p.read_text(encoding="utf-8"))
        rows = d["rows"]
        out = {"code": d["code"], "count": d["count"],
               "start": d["start"], "end": d["end"],
               "dates": [r["date"] for r in rows]}
        for key, src in FIELDS:
            out[key] = [r.get(src) for r in rows]
        series[d["code"]] = out

    bundle = {
        "meta": json.loads((DATA / "meta.json").read_text(encoding="utf-8")),
        "indices": json.loads((CONFIG / "indices.json").read_text(encoding="utf-8")),
        "events": json.loads((CONFIG / "market_events.json").read_text(encoding="utf-8")),
        "snapshot": json.loads((DATA / "snapshot.json").read_text(encoding="utf-8")),
        "series": series,
    }
    target = DATA / "bundle.js"
    target.write_text("window.MQ_DATA = " + json.dumps(bundle, ensure_ascii=False, separators=(",", ":")) + ";\n",
                      encoding="utf-8")
    print("bundle:", target, f"{target.stat().st_size/1024/1024:.2f} MB")
    for code, s in series.items():
        print(" ", code, s["count"], s["start"], "->", s["end"])

if __name__ == "__main__":
    main()
