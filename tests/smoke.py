"""Run with: python tests/smoke.py"""

from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
import json
import sys
from urllib.error import HTTPError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from server import Handler  # noqa: E402


def get_json(url):
    try:
        with urlopen(url, timeout=3) as response:
            return response.status, json.load(response), response.headers
    except HTTPError as error:
        return error.code, json.load(error), error.headers


server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
thread = Thread(target=server.serve_forever, daemon=True)
thread.start()
base = f"http://127.0.0.1:{server.server_port}"
try:
    status, data, headers = get_json(base + "/api/stock?symbol=AAPL")
    assert status == 200 and data["symbol"] == "AAPL"
    assert data["source"] == "mock" and len(data["history"]) == 30
    assert headers["Access-Control-Allow-Origin"] == "http://localhost:5173"
    status, data, _ = get_json(base + "/api/stock?symbol=UNKNOWN")
    assert status == 404 and "error" in data
    status, data, _ = get_json(base + "/api/stock?symbol=%3Cscript%3E")
    assert status == 400 and "error" in data
    status, data, _ = get_json(base + "/api/health")
    assert status == 200 and data["status"] == "ok"
    html = (ROOT / "frontend" / "index.html").read_text(encoding="utf-8")
    assert 'id="search-form"' in html and 'src="app.js"' in html
    print("PASS: success/404/400/health/CORS/frontend entry")
finally:
    server.shutdown()
    server.server_close()
