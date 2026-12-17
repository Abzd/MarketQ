"""Local server for MarketQ: static files + one aggregate read of the daily txt files.

Usage: python scripts/serve.py [--port 8000]
Then open http://127.0.0.1:8000/

GET /api/index-valuations -> HEADER + every daily data row (plain text, | delimited).
The folder tree is scanned on each request, so dropping in a new YYYY/M/D folder
makes the new day show up on the next page refresh, with no build step.
"""
import argparse
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import dataset_io as io


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(io.ROOT), **kwargs)

    def do_GET(self):
        if self.path.split("?")[0] == "/api/index-valuations":
            body = io.merged_text().encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def log_message(self, fmt, *args):
        if "/api/" in (self.path or ""):
            super().log_message(fmt, *args)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    args = ap.parse_args()
    n = len(io.all_daily_files())
    print(f"MarketQ: {n} daily folders under data/", flush=True)
    print(f"open http://127.0.0.1:{args.port}/", flush=True)
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
