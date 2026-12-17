// The hosted Worker mirrors backend/market.py and can run without a Python runtime.
function symbolFor(raw) {
  const match = /^(sh|sz|bj)?([0-9]{6})(?:\.(sh|sz|bj))?$/.exec(raw.trim().toLowerCase());
  if (!match || (match[1] && match[3])) throw new Error("请输入 6 位 A 股代码，例如 600519 或 000001.SZ");
  const [, prefix, code, suffix] = match;
  const market = /^(600|601|603|605|688|689)/.test(code) ? "sh"
    : /^(000|001|002|003|300|301)/.test(code) ? "sz"
    : /^(43|83|87|88|92)/.test(code) ? "bj" : "";
  if (!market) throw new Error("不支持该代码，请输入沪深京 A 股代码");
  if ((prefix || suffix || market) !== market) throw new Error("交易所与股票代码不匹配");
  return market + code;
}

function normalizeMarket(data, symbol, period) {
  const qt = data.qt[symbol];
  if (!Array.isArray(qt) || qt[2] !== symbol.slice(2) || !qt[1]) throw new Error("Missing quote");
  let bars;
  if (period === "minute") {
    const date = data.data.date.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
    let before = 0;
    bars = [];
    for (const row of data.data.data) {
      const [clock, price, total] = row.split(/\s+/);
      if (!(clock >= "0930" && clock <= "1130" || clock >= "1300" && clock <= "1500")) continue;
      const time = date + " " + clock.slice(0, 2) + ":" + clock.slice(2);
      bars.push([time, +price, +price, +price, +price, +total - before]);
      before = +total;
    }
  } else {
    bars = data[period].map(([time, op, close, high, low, volume]) => [
      period === "day" ? time : time.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)$/, "$1-$2-$3 $4:$5"),
      +op, +close, +high, +low, +volume,
    ]);
  }
  let previous = "";
  for (const [stamp, op, close, high, low, volume] of bars) {
    if (stamp <= previous || !/^\d{4}-\d\d-\d\d( \d\d:\d\d)?$/.test(stamp)
        || ![op, close, high, low, volume].every(Number.isFinite) || volume < 0
        || low <= 0 || low > Math.min(op, close) || high < Math.max(op, close)) throw new Error("Invalid bar");
    previous = stamp;
  }
  if (!bars.length) throw new Error("Empty series");
  const [last, prev, open, high, low, volume, amount] = [3, 4, 5, 33, 34, 6, 37].map(i => Number(qt[i] || 0));
  return {symbol, name: qt[1], period, source: "腾讯证券", fetched_at: beijingTime(),
    quote: {last, prev, open, high, low, volume, amount}, bars};
}

function indicators(rows) {
  const round = n => Number(n.toFixed(4));
  let fast = rows[0][2], slow = fast, dea = 0;
  const closes = [];
  return rows.map(([time, open, close, high, low, volume]) => {
    closes.push(close);
    const bar = {time, open, close, high, low, volume, upper: null, lower: null};
    for (const n of [5, 10, 20]) {
      const window = closes.slice(-n);
      const mean = window.reduce((a, b) => a + b, 0) / n;
      bar["ma" + n] = window.length === n ? round(mean) : null;
      if (n === 20 && window.length === n) {
        const sigma = Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
        bar.upper = round(mean + 2 * sigma);
        bar.lower = round(mean - 2 * sigma);
      }
    }
    fast += (close - fast) * 2 / 13;
    slow += (close - slow) * 2 / 27;
    const dif = fast - slow;
    dea += (dif - dea) * 2 / 10;
    return {...bar, dif: round(dif), dea: round(dea), macd: round(2 * (dif - dea))};
  });
}

async function fetchMarket(symbol, period) {
  const path = {
    day: `fqkline/get?param=${symbol},day,,,350,`,
    m5: `kline/mkline?param=${symbol},m5,,240`,
    minute: `minute/query?code=${symbol}`,
  }[period];
  const hosts = period === "m5" ? ["ifzq", "web.ifzq"] : ["web.ifzq", "ifzq"];
  for (const host of hosts) {
    try {
      const res = await getSource(`https://${host}.gtimg.cn/appstock/app/${path}`, "https://gu.qq.com/");
      return normalizeMarket(JSON.parse(res).data[symbol], symbol, period);
    } catch (error) {
      console.warn(host, error.message);
    }
  }
  throw new Error("暂未取得该股票的行情，请核对代码或稍后重试");
}

async function marketApi(params) {
  let symbol;
  try {
    symbol = symbolFor(params.get("symbol") || "");
  } catch (error) {
    return json(400, {error: error.message});
  }
  const period = params.get("period") || "day";
  if (!["day", "m5", "minute"].includes(period)) return json(400, {error: "行情周期仅支持 day、m5 或 minute"});
  const key = symbol + "-" + period;
  try {
    const {bars, ...info} = await cached(key, 60000, () => fetchMarket(symbol, period), SNAPSHOTS[key]);
    if (params.get("preview") === "1") {
      return json(200, {...info, trend: bars.slice(-24).map(row => row[2]), date: bars.at(-1)[0]});
    }
    return json(200, {...info, bars: indicators(bars)});
  } catch (error) {
    return json(502, {error: error.message});
  }
}
