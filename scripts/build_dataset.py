"""Build the page-facing pieces from the archive txt dataset.

    python scripts/build_dataset.py                 # regenerate manifest.js + file:// wrapper
    python scripts/build_dataset.py --migrate      # one-off: data/series/*.json -> txt archive
    python scripts/build_dataset.py --as-of 2026-12-07

The txt file is the single source of truth. This script only produces:
  * rs_data/YYYY/M/D/IndexValuation.js  (file:// loader, a string copy of the txt)
  * data/manifest.js                    (config + meta + dataset descriptor)
"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import dataset_io as io

ROOT = io.ROOT
DATA = ROOT / "data"
CONFIG = ROOT / "config"


def latest_archive():
    dirs = [p for p in io.RS_DATA.glob("*/*/*") if (p / io.FILE_NAME).exists()]
    if not dirs:
        raise SystemExit("no IndexValuation.txt found under rs_data/")
    return max(dirs, key=lambda p: tuple(int(x) for x in p.relative_to(io.RS_DATA).parts))


def migrate(folder):
    """Convert the legacy per-index JSON series into one archive txt."""
    files = sorted((DATA / "series").glob("*.json"))
    if not files:
        raise SystemExit("no data/series/*.json to migrate")
    buckets = {}
    for p in files:
        d = json.loads(p.read_text(encoding="utf-8"))
        buckets[d["code"]] = {r["date"]: r for r in d["rows"]}
    order = [i["code"] for i in json.loads((CONFIG / "indices.json").read_text(encoding="utf-8"))["indices"]]
    path, n = io.write_dataset(buckets, folder, order)
    print("wrote", path.relative_to(ROOT), n, "rows")
    meta = json.loads((DATA / "meta.json").read_text(encoding="utf-8"))
    snap = json.loads((DATA / "snapshot.json").read_text(encoding="utf-8"))
    (folder / io.META_NAME).write_text(
        json.dumps({"meta": meta, "snapshot": snap}, ensure_ascii=False, indent=2), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--migrate", action="store_true")
    ap.add_argument("--as-of", default=None, help="archive date YYYY-MM-DD")
    args = ap.parse_args()

    folder = io.archive_dir(args.as_of) if args.as_of else (io.archive_dir() if args.migrate else latest_archive())
    if args.migrate:
        migrate(folder)
    txt = folder / io.FILE_NAME
    if not txt.exists():
        raise SystemExit("missing " + str(txt))

    wrapper = io.write_wrapper(folder)
    meta_file = folder / io.META_NAME
    aux = json.loads(meta_file.read_text(encoding="utf-8")) if meta_file.exists() else {"meta": {}, "snapshot": {}}

    lines = txt.read_text(encoding="utf-8").splitlines()
    dates = sorted({l.split(io.DELIMITER)[1] for l in lines[1:] if l})
    manifest = {
        "dataset": {
            "base": folder.relative_to(ROOT).as_posix(),
            "file": io.FILE_NAME,
            "wrapper": io.WRAPPER_NAME,
            "delimiter": io.DELIMITER,
            "code_col": io.CODE_COL,
            "date_col": io.DATE_COL,
            "columns": [c[0] for c in io.COLUMNS],
            "keys": [c[2] for c in io.COLUMNS],
            "header": io.HEADER,
            "rows": max(0, len(lines) - 1),
            "date_start": dates[0] if dates else None,
            "date_end": dates[-1] if dates else None,
        },
        "meta": aux.get("meta", {}),
        "snapshot": aux.get("snapshot", {}),
        "indices": json.loads((CONFIG / "indices.json").read_text(encoding="utf-8")),
        "events": json.loads((CONFIG / "market_events.json").read_text(encoding="utf-8")),
    }
    DATA.mkdir(exist_ok=True)
    out = DATA / "manifest.js"
    out.write_text("window.MQ_MANIFEST = " + json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + ";\n",
                   encoding="utf-8")
    print("wrote", wrapper.relative_to(ROOT), f"{wrapper.stat().st_size/1024/1024:.2f} MB")
    print("wrote", out.relative_to(ROOT), f"{out.stat().st_size/1024:.1f} KB")
    print("dataset:", manifest["dataset"]["base"], manifest["dataset"]["rows"], "rows",
          manifest["dataset"]["date_start"], "->", manifest["dataset"]["date_end"])


if __name__ == "__main__":
    main()
