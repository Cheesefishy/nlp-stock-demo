"""Refresh the five example stocks' dated fallback files using real quotes."""

from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import market


def capture(pair):
    symbol, period = pair
    data = market.get_source(symbol, period)
    path = market.SNAPSHOTS / f"{symbol}-{period}.json"
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(symbol, data["name"], period, len(data["bars"]), data["bars"][-1], data["quote"]["prev"])


if __name__ == "__main__":
    symbols = ["sh600519", "sz300750", "sz000001", "sz002594", "sh600036"]
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(capture, [(s, p) for s in symbols for p in market.PERIODS]))
