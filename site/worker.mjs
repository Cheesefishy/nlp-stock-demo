// Keep the phase-one API available to existing clients.
const STOCKS = {
  AAPL: { name: "Apple Inc.", market: "NASDAQ", currency: "USD", price: 238.41, previous_close: 235.87 },
  MSFT: { name: "Microsoft Corp.", market: "NASDAQ", currency: "USD", price: 427.18, previous_close: 430.02 },
  NVDA: { name: "NVIDIA Corp.", market: "NASDAQ", currency: "USD", price: 142.63, previous_close: 139.54 },
  TSLA: { name: "Tesla Inc.", market: "NASDAQ", currency: "USD", price: 301.72, previous_close: 298.66 },
  SH600519: { name: "贵州茅台", market: "上交所", currency: "CNY", price: 1568.00, previous_close: 1552.10 },
  SZ000001: { name: "平安银行", market: "深交所", currency: "CNY", price: 11.38, previous_close: 11.46 },
};

function seriesFor(symbol, price) {
  const seed = [...symbol].reduce((sum, char, index) => sum + (index + 1) * char.charCodeAt(0), 0);
  return Array.from({ length: 30 }, (_, day) => {
    const trend = (day - 14) * 0.0014;
    const wave = (((seed + day * 17) % 19) - 9) * 0.0028;
    return Math.round(price * (1 + trend + wave) * 100) / 100;
  }).map((value, index) => index === 29 ? price : value);
}

function json(status, value) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" },
  });
}

function beijingTime() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 19) + "+08:00";
}

async function getSource(url, referer) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(url, {headers: {Referer: referer}, signal: controller.signal});
    if (!response.ok) throw new Error("HTTP " + response.status);
    return await response.text();
  } finally {
    clearTimeout(timeout);
  }
}

const cache = new Map();
async function cached(key, ttl, load, fallback) {
  const old = cache.get(key);
  if (old && Date.now() - old.time < ttl) return {...old.data, mode: "cache"};
  try {
    const data = await load();
    cache.set(key, {data, time: Date.now()});
    if (cache.size > 64) cache.delete(cache.keys().next().value);
    return {...data, mode: "live"};
  } catch (error) {
    if (!old && !fallback) throw error;
    return {...(old?.data || fallback), mode: "stale"};
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") return json(200, { status: "ok", market_source: "腾讯证券", news_source: "东方财富网" });
    if (url.pathname === "/api/market") return marketApi(url.searchParams);
    if (url.pathname === "/api/news") return newsApi(url.searchParams);
    if (url.pathname === "/api/stock") {
      const symbol = (url.searchParams.get("symbol") || "").trim().toUpperCase();
      if (!/^[A-Z0-9]{1,12}$/.test(symbol)) return json(400, { error: "请输入 1–12 位英文字母或数字的股票代码" });
      const stock = STOCKS[symbol];
      if (!stock) return json(404, { error: `暂无 ${symbol} 的演示数据`, supported: Object.keys(STOCKS) });
      const change = Math.round((stock.price - stock.previous_close) * 100) / 100;
      return json(200, {
        symbol, ...stock,
        change,
        change_percent: Math.round(change / stock.previous_close * 10000) / 100,
        history: seriesFor(symbol, stock.price),
        source: "mock",
        notice: "教学演示数据，非实时行情，不构成投资建议",
      });
    }
    const asset = ASSETS[url.pathname === "/" || url.pathname === "/market.html" ? "/index.html" : url.pathname];
    if (asset) return new Response(asset[1], { headers: { "content-type": asset[0] } });
    return new Response("Not found", { status: 404 });
  },
};
