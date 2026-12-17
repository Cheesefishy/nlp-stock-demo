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
import market  # noqa: E402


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
    for path, script in [("/", "app.js"), ("/market.html", "app.js"), ("/news.html", "news.js")]:
        with urlopen(base + path, timeout=3) as response:
            assert f'src="{script}"' in response.read().decode("utf-8")
    print("PASS: legacy stock API, health/CORS and frontend entries")

    for bad in ["abc", "999999", "sz600519", "sh600519.sh", "600519&period=bad"]:
        assert get_json(base + "/api/market?symbol=" + bad)[0] == 400
    assert market.symbol_for("920002.BJ") == "bj920002"
    assert market.symbol_for("SZ000001") == "sz000001"
    sample = market.indicators([[str(i), i, i, i, i, 0] for i in range(1, 21)])
    assert sample[3]["ma5"] is None and sample[4]["ma5"] == 3
    assert sample[18]["upper"] is None and sample[-1]["ma20"] == 10.5
    assert (sample[-1]["upper"], sample[-1]["lower"]) == (22.0326, -1.0326)
    assert (sample[1]["dif"], sample[1]["dea"], sample[1]["macd"]) == (0.0798, 0.016, 0.1276)
    with patch.object(market, "get_source", side_effect=market.Unavailable("offline")):
        for period in market.PERIODS:
            status, data, _ = get_json(base + "/api/market?symbol=600519.SH&period=" + period)
            assert status == 200 and data["mode"] == "stale" and data["period"] == period
            bars = data["bars"]
            assert bars and all(a["time"] < b["time"] for a, b in zip(bars, bars[1:]))
            assert all(b["low"] <= b["close"] <= b["high"] and b["volume"] >= 0 for b in bars)
        assert get_json(base + "/api/market?symbol=601318")[0] == 502
    qt = ["0"] * 38
    qt[1:3] = ["中国平安", "601318"]
    points = {"date": "20261217", "data": ["0930 10 12 12000", "0931 11 15 15300", "1501 10 17 17300"]}
    normalized = market.normalize({"qt": {"sh601318": qt}, "data": points}, "sh601318", "minute")
    assert [b[-1] for b in normalized["bars"]] == [12, 3]
    with patch.object(market, "get_source", return_value=normalized) as fetch:
        for mode in ["live", "cache"]:
            status, data, _ = get_json(base + "/api/market?symbol=601318&period=minute&preview=1")
            assert status == 200 and data["mode"] == mode and data["trend"] == [10, 11]
        fetch.assert_called_once_with("sh601318", "minute")
    print("PASS: market validation, timestamps, volume, MA/BOLL/MACD, cache and dated fallback")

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
