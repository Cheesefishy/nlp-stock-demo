"""Serve the interactive market dashboard, news and legacy stock API."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import sqlite3
from urllib.parse import parse_qs, urlparse

import news
import market


ROOT = Path(__file__).resolve().parents[1]
NEWS_DB = Path(os.environ.get("FINSCOPE_NEWS_DB", str(ROOT / "data" / "news.sqlite3")))
STATIC_FILES = {
    "/": ("index.html", "text/html"),
    "/index.html": ("index.html", "text/html"),
    "/market.html": ("index.html", "text/html"),
    "/news.html": ("news.html", "text/html"),
    "/chart.js": ("chart.js", "text/javascript"),
    "/style.css": ("style.css", "text/css"),
    "/app.js": ("app.js", "text/javascript"),
    "/news.css": ("news.css", "text/css"),
    "/news.js": ("news.js", "text/javascript"),
}

STOCKS = {
    "AAPL": {"name": "Apple Inc.", "market": "NASDAQ", "currency": "USD", "price": 238.41, "previous_close": 235.87},
    "MSFT": {"name": "Microsoft Corp.", "market": "NASDAQ", "currency": "USD", "price": 427.18, "previous_close": 430.02},
    "NVDA": {"name": "NVIDIA Corp.", "market": "NASDAQ", "currency": "USD", "price": 142.63, "previous_close": 139.54},
    "TSLA": {"name": "Tesla Inc.", "market": "NASDAQ", "currency": "USD", "price": 301.72, "previous_close": 298.66},
    "SH600519": {"name": "贵州茅台", "market": "上交所", "currency": "CNY", "price": 1568.00, "previous_close": 1552.10},
    "SZ000001": {"name": "平安银行", "market": "深交所", "currency": "CNY", "price": 11.38, "previous_close": 11.46},
}


def series_for(symbol, price):
    """Produce stable demonstration data; no network or live prices are used."""
    seed = sum((i + 1) * ord(char) for i, char in enumerate(symbol))
    values = []
    for day in range(30):
        trend = (day - 14) * 0.0014
        wave = (((seed + day * 17) % 19) - 9) * 0.0028
        values.append(round(price * (1 + trend + wave), 2))
    values[-1] = price
    return values


class Handler(BaseHTTPRequestHandler):
    def send_json(self, status, payload):
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Access-Control-Allow-Origin", os.environ.get("CORS_ORIGIN", "http://localhost:5173"))
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(encoded)

    def do_OPTIONS(self):
        self.send_json(204, {})

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path in STATIC_FILES:
            filename, mime = STATIC_FILES[parsed.path]
            content = (ROOT / "frontend" / filename).read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", mime + "; charset=utf-8")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)
            return
        if parsed.path == "/api/health":
            self.send_json(200, {"status": "ok", "market_source": market.SOURCE, "news_source": news.SOURCE})
            return
        if parsed.path == "/api/market":
            args = parse_qs(parsed.query)
            try:
                data = market.lookup(args.get("symbol", [""])[0], args.get("period", ["day"])[0],
                                     args.get("preview", [""])[0] == "1")
            except ValueError as exc:
                self.send_json(400, {"error": str(exc)})
            except market.Unavailable as exc:
                self.send_json(502, {"error": str(exc)})
            else:
                self.send_json(200, data)
            return
        if parsed.path == "/api/news":
            self.handle_news(parse_qs(parsed.query).get("q", [""])[0])
            return
        if parsed.path != "/api/stock":
            self.send_json(404, {"error": "接口不存在"})
            return
        raw = parse_qs(parsed.query).get("symbol", [""])[0].strip().upper()
        if not re.fullmatch(r"[A-Z0-9]{1,12}", raw):
            self.send_json(400, {"error": "请输入 1–12 位英文字母或数字的股票代码"})
            return
        stock = STOCKS.get(raw)
        if stock is None:
            self.send_json(404, {"error": f"暂无 {raw} 的演示数据", "supported": list(STOCKS)})
            return
        delta = round(stock["price"] - stock["previous_close"], 2)
        self.send_json(200, {
            "symbol": raw, **stock,
            "change": delta,
            "change_percent": round(delta / stock["previous_close"] * 100, 2),
            "history": series_for(raw, stock["price"]),
            "source": "mock",
            "notice": "教学演示数据，非实时行情，不构成投资建议",
        })

    def handle_news(self, raw_query):
        try:
            query = news.normalize_query(raw_query)
        except ValueError as exc:
            self.send_json(400, {"error": str(exc)})
            return
        try:
            snapshot = news.search(query, NEWS_DB)
        except news.SourceUnavailable as exc:
            self.log_error("%s", exc.__cause__ or exc)
            self.send_json(502, {"error": str(exc)})
        except (OSError, sqlite3.Error) as exc:
            self.log_error("%s", exc)
            self.send_json(500, {"error": "新闻数据写入失败，请检查 SQLite 文件和目录权限"})
        else:
            self.send_json(200, snapshot)


if __name__ == "__main__":
    port = int(os.environ.get("API_PORT", "8000"))
    host = os.environ.get("API_HOST", "127.0.0.1")
    print(f"FinScope listening on http://{host}:{port}", flush=True)
    ThreadingHTTPServer((host, port), Handler).serve_forever()
