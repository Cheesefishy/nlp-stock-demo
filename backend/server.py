"""Dependency-free mock stock API for the NLP course prototype."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
from urllib.parse import parse_qs, urlparse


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
        if parsed.path == "/api/health":
            self.send_json(200, {"status": "ok", "mode": "mock"})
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


if __name__ == "__main__":
    port = int(os.environ.get("API_PORT", "8000"))
    print(f"Mock API listening on http://localhost:{port}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
