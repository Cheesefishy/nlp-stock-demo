"""Run with: python tests/smoke.py"""

from contextlib import closing
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import json
import sqlite3
import sys
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
import news  # noqa: E402
import server  # noqa: E402


def get_json(url):
    try:
        with urlopen(url, timeout=3) as response:
            return response.status, json.load(response), response.headers
    except HTTPError as error:
        return error.code, json.load(error), error.headers


httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
thread = Thread(target=httpd.serve_forever, daemon=True)
thread.start()
base = f"http://127.0.0.1:{httpd.server_port}"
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
    for path, script in [("/", "news.js"), ("/market.html", "app.js")]:
        with urlopen(base + path, timeout=3) as response:
            assert f'src="{script}"' in response.read().decode("utf-8")
    print("PASS: phase-one stock API, health/CORS and both frontend entries")

    article = {
        "code": "demo-1", "url": "http://finance.eastmoney.com/a/1.html?from=search",
        "title": "<em>贵州茅台</em> 发布公告", "content": "甲&nbsp;　　乙\u200b<br>丙",
        "date": "2026-12-10 12:00:00", "mediaName": "示例媒体",
    }
    rows = [
        article,
        {**article, "code": "demo-2", "url": "https://finance.eastmoney.com/a/1.html"},
        {**article, "code": "demo-3", "url": "https://finance.eastmoney.com/a/2.html",
         "title": "贵州茅台 发布公告"},
        {**article, "url": "https://example.org/not-eastmoney"},
    ]
    with TemporaryDirectory() as directory:
        db_path = Path(directory) / "news.sqlite3"
        with patch.object(server, "NEWS_DB", db_path):
            status, _, _ = get_json(base + "/api/news?q=%3Cscript%3E")
            assert status == 400
            with patch.object(news, "fetch_articles", return_value=rows) as fetch:
                status, data, _ = get_json(base + "/api/news?q=SH600519")
                assert status == 200 and data["mode"] == "live"
                assert data["received"] == 4 and data["duplicates"] == 2 and data["discarded"] == 1
                assert len(data["items"]) == 1
                item = data["items"][0]
                assert item["summary"] == "甲 乙 丙" and item["raw_title"] == article["title"]
                assert item["title"] == "贵州茅台 发布公告"
                status, again, _ = get_json(base + "/api/news?q=600519.SH")
                assert status == 200 and again["mode"] == "cache" and again["items"] == data["items"]
                fetch.assert_called_once_with("600519")
            with closing(sqlite3.connect(str(db_path))) as db, db:
                assert db.execute("SELECT raw_title, title FROM news_items").fetchall() == [
                    (article["title"], item["title"]),
                ]
                db.execute("UPDATE news_searches SET fetched_at = '2020-01-01T00:00:00+08:00'")
            with patch.object(news, "fetch_articles", side_effect=news.SourceUnavailable("上游故障")):
                status, stale, _ = get_json(base + "/api/news?q=600519")
                assert status == 200 and stale["mode"] == "stale" and stale["items"] == data["items"]
                status, _, _ = get_json(base + "/api/news?q=300750")
                assert status == 502
            with patch.object(news, "fetch_articles", return_value=[]):
                status, empty, _ = get_json(base + "/api/news?q=300750")
                assert status == 200 and empty["items"] == [] and empty["received"] == 0
    print("PASS: news validation, cleaning, deduplication, SQLite, cache and upstream failure")
finally:
    httpd.shutdown()
    httpd.server_close()
