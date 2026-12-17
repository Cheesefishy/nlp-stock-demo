"""Tencent Securities A-share data. Volumes are in lots (100 shares)."""

from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from http.client import HTTPException
import json
import math
from pathlib import Path
import re
from threading import Lock
from time import monotonic
from urllib.request import Request, urlopen

SOURCE = "腾讯证券"
PERIODS = ("day", "m5", "minute")
TZ = timezone(timedelta(hours=8))
SNAPSHOTS = Path(__file__).with_name("snapshots")
_cache, _lock = OrderedDict(), Lock()


class Unavailable(Exception):
    pass


def symbol_for(raw):
    match = re.fullmatch(r"(sh|sz|bj)?([0-9]{6})(?:\.(sh|sz|bj))?", raw.strip().lower())
    if not match or (match[1] and match[3]):
        raise ValueError("请输入 6 位 A 股代码，例如 600519 或 000001.SZ")
    code = match[2]
    if code.startswith(("600", "601", "603", "605", "688", "689")):
        market = "sh"
    elif code.startswith(("000", "001", "002", "003", "300", "301")):
        market = "sz"
    elif code.startswith(("43", "83", "87", "88", "92")):
        market = "bj"
    else:
        raise ValueError("不支持该代码，请输入沪深京 A 股代码")
    if (match[1] or match[3] or market) != market:
        raise ValueError("交易所与股票代码不匹配")
    return market + code


def get_source(symbol, period):
    path = {
        "day": f"fqkline/get?param={symbol},day,,,350,",
        "m5": f"kline/mkline?param={symbol},m5,,240",
        "minute": f"minute/query?code={symbol}",
    }[period]
    hosts = ["web.ifzq", "ifzq"] if period != "m5" else ["ifzq", "web.ifzq"]
    for host in hosts:
        try:
            url = f"https://{host}.gtimg.cn/appstock/app/{path}"
            request = Request(url, headers={"Referer": "https://gu.qq.com/"})
            with urlopen(request, timeout=4) as response:
                payload = json.loads(response.read(512_000))
            return normalize(payload["data"][symbol], symbol, period)
        except (OSError, HTTPException, ValueError, KeyError, TypeError, IndexError, AttributeError) as exc:
            last = exc
    raise Unavailable("暂未取得该股票的行情，请核对代码或稍后重试") from last


def normalize(data, symbol, period):
    qt = data["qt"][symbol]
    if not isinstance(qt, list) or qt[2] != symbol[2:] or not qt[1]:
        raise ValueError("Missing quote")
    bars = []
    if period == "minute":
        series = data["data"]
        date = datetime.strptime(series["date"], "%Y%m%d").date().isoformat()
        before = 0
        for row in series["data"]:
            clock, price, total, amount = row.split()[:4]
            if not ("0930" <= clock <= "1130" or "1300" <= clock <= "1500"):
                continue
            stamp = date + " " + clock[:2] + ":" + clock[2:]
            volume = float(total) - before
            before = float(total)
            bars.append([stamp, *([float(price)] * 4), volume])
    else:
        for row in data[period]:
            stamp = row[0] if period == "day" else datetime.strptime(
                row[0], "%Y%m%d%H%M").strftime("%Y-%m-%d %H:%M")
            bars.append([stamp, *map(float, row[1:6])])
    previous = ""
    for stamp, op, close, high, low, volume in bars:
        if (stamp <= previous or not 0 < low <= min(op, close) <= max(op, close) <= high
                or volume < 0 or not all(map(math.isfinite, (op, close, high, low, volume)))):
            raise ValueError("Invalid price or volume")
        previous = stamp
    if not bars:
        raise ValueError("Empty series")
    return {
        "symbol": symbol, "name": qt[1], "period": period, "source": SOURCE,
        "fetched_at": datetime.now(TZ).isoformat(timespec="seconds"),
        "quote": dict(zip(("last", "prev", "open", "high", "low", "volume", "amount"),
                          (float(qt[i] or 0) for i in (3, 4, 5, 33, 34, 6, 37)))),
        "bars": bars,
    }


def indicators(rows):
    """Compute on the full chronological series before the chart zooms."""
    fast = slow = rows[0][2]
    dea = 0
    closes, result = [], []
    for stamp, op, close, high, low, volume in rows:
        closes.append(close)
        bar = dict(time=stamp, open=op, close=close, high=high, low=low, volume=volume)
        for n in (5, 10, 20):
            bar[f"ma{n}"] = round(sum(closes[-n:]) / n, 4) if len(closes) >= n else None
        bar["upper"] = bar["lower"] = None
        if len(closes) >= 20:
            mean = sum(closes[-20:]) / 20
            sigma = math.sqrt(sum((v - mean) ** 2 for v in closes[-20:]) / 20)
            bar.update(upper=round(mean + 2 * sigma, 4), lower=round(mean - 2 * sigma, 4))
        fast += (close - fast) * 2 / 13
        slow += (close - slow) * 2 / 27
        dif = fast - slow
        dea += (dif - dea) * 2 / 10
        bar.update(dif=round(dif, 4), dea=round(dea, 4), macd=round(2 * (dif - dea), 4))
        result.append(bar)
    return result


def lookup(raw, period="day", preview=False):
    symbol = symbol_for(raw)
    if period not in PERIODS:
        raise ValueError("行情周期仅支持 day、m5 或 minute")
    key = (symbol, period)
    with _lock:
        old = _cache.get(key)
    if old and monotonic() - old[0] < 60:
        data, mode = old[1], "cache"
    else:
        try:
            data, mode = get_source(symbol, period), "live"
            with _lock:
                _cache[key] = (monotonic(), data)
                _cache.move_to_end(key)
                if len(_cache) > 64:
                    _cache.popitem(last=False)
        except Unavailable:
            path = SNAPSHOTS / f"{symbol}-{period}.json"
            if old:
                data = old[1]
            elif path.exists():
                data = json.loads(path.read_text(encoding="utf-8"))
            else:
                raise
            mode = "stale"
    response = {**data, "mode": mode}
    bars = response.pop("bars")
    if preview:
        response.update(trend=[row[2] for row in bars[-24:]], date=bars[-1][0])
    else:
        response["bars"] = indicators(bars)
    return response
