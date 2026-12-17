const $ = id => document.getElementById(id);
const displayChart = createChart();
const defaults = ["sh600519", "sz300750", "sz000001", "sz002594", "sh600036"];
const quotes = new Map();
const price = n => n > 0 ? n.toFixed(2) : "—";
const signed = n => (n > 0 ? "+" : "") + n.toFixed(2);
const color = n => n > 0 ? "up" : n < 0 ? "down" : "";
const percent = q => q.prev && q.last ? signed(100 * (q.last - q.prev) / q.prev) + "%" : "—";
const code = s => s.slice(2);
const compact = value => value >= 1e8 ? (value / 1e8).toFixed(2) + "亿" :
  value >= 1e4 ? (value / 1e4).toFixed(2) + "万" : String(value);
let watch = defaults.slice(), current, request, newsRequest;
try {
  const saved = JSON.parse(localStorage.getItem("finscope.watch"));
  if (Array.isArray(saved)) watch = saved.filter(s => /^(sh|sz|bj)\d{6}$/.test(s)).slice(0, 20);
} catch { /* Browser storage may be disabled. */ }

async function get(url, signal) {
  const response = await fetch(url, {signal, cache: "no-store"});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "服务暂时不可用，请稍后重试");
  return data;
}
function message(text = "") {
  $("message").textContent = text;
  $("message").hidden = !text;
}
function empty(parent, text) {
  const p = document.createElement("p");
  p.className = "empty";
  p.textContent = text;
  parent.replaceChildren(p);
}
function spark(trend) {
  const lo = Math.min(...trend), range = Math.max(...trend) - lo || 1;
  const points = trend.map((v,i) => [i * 80 / (trend.length - 1 || 1), 29 - (v - lo) / range * 25].join(",")).join(" ");
  return `<svg viewBox="0 0 80 32" aria-hidden="true" preserveAspectRatio="none"><polygon points="0,32 ${points} 80,32" stroke="none" fill="currentColor" opacity=".09"/><polyline points="${points}" stroke-width="1.6"/></svg>`;
}
function renderList() {
  const list = $("watchlist");
  const offset = list.scrollTop;
  const active = watch.includes(current?.symbol);
  $("star").disabled = !current;
  $("star").setAttribute("aria-pressed", active);
  $("star").title = active ? "移出自选" : "加入自选";
  $("star").setAttribute("aria-label", $("star").title);
  list.replaceChildren();
  if (!watch.length) empty(list, "点击股票名称旁的星标加入自选。");
  const dates = new Set(), stale = watch.some(s => quotes.get(s)?.mode === "stale");
  for (const symbol of watch) {
    const data = quotes.get(symbol), row = document.createElement("button");
    row.className = "stock";
    row.setAttribute("aria-current", symbol === current?.symbol);
    row.onclick = () => load(symbol, current?.period);
    row.innerHTML = "<span><strong></strong><small></small></span><span></span><span><b></b><span></span></span>";
    row.querySelector("strong").textContent = data?.name || code(symbol);
    row.querySelector("small").textContent = data ? code(symbol) : data === null ? "点击重试" : "加载中…";
    if (data) {
      const q = data.quote;
      dates.add(data.date);
      row.title = (data.mode === "stale" ? "历史快照 " : "") + data.date + " · 近 24 个交易日收盘价";
      row.children[1].className = row.children[2].className = color(q.last - q.prev);
      row.children[1].innerHTML = spark(data.trend);
      row.querySelector("b").textContent = price(q.last);
      row.lastChild.lastChild.textContent = percent(q);
    }
    list.append(row);
  }
  $("watch-date").textContent = (stale ? "含快照 " : "") + (dates.size === 1 ? [...dates][0] : dates.size > 1 ? "交易日不一" : "");
  list.scrollTop = offset;
}
async function preview(symbol) {
  try {
    quotes.set(symbol, await get("/api/market?symbol=" + symbol + "&preview=1"));
  } catch { if (!quotes.has(symbol)) quotes.set(symbol, null); }
  renderList();
}
function refreshList() {
  renderList();
  for (const s of watch) if (current?.symbol !== s || current.period !== "day") preview(s);
}
$("star").onclick = () => {
  if (!current) return;
  const s = current.symbol;
  if (watch.includes(s)) watch = watch.filter(item => item !== s);
  else {
    if (watch.length >= 20) return message("自选股已满 20 只，请先移出一只。");
    watch.unshift(s);
    if (!quotes.get(s)) preview(s);
  }
  try { localStorage.setItem("finscope.watch", JSON.stringify(watch)); } catch { message("浏览器未允许保存，自选仅在本页有效。"); }
  renderList();
};

async function headlines(symbol) {
  newsRequest?.abort();
  const controller = newsRequest = new AbortController();
  const feed = $("headlines");
  $("news-link").href = $("more").href = "/news.html?q=" + code(symbol);
  empty(feed, "正在加载新闻…");
  try {
    const data = await get("/api/news?q=" + code(symbol), controller.signal);
    if (controller.signal.aborted) return;
    feed.replaceChildren();
    if (!data.items.length) empty(feed, "暂无相关新闻。");
    for (const item of data.items.slice(0, 3)) {
      const link = document.createElement("a");
      link.href = item.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const title = document.createElement("span"), meta = document.createElement("small");
      title.textContent = item.title;
      meta.textContent = [data.mode === "stale" ? "历史快照" : "", item.publisher, item.published_at.slice(5, 16)].filter(Boolean).join("  ·  ");
      link.append(title, meta);
      feed.append(link);
    }
  } catch {
    if (!controller.signal.aborted) empty(feed, "暂时无法获取新闻，请稍后刷新。");
  }
}

function render(data) {
  const {symbol, period, quote: q, bars, mode} = data;
  const delta = q.last - q.prev;
  const date = bars.at(-1).time;
  document.title = data.name + " " + code(symbol) + " · FinScope";
  $("name").textContent = data.name;
  $("ticker").textContent = code(symbol);
  $("exchange").textContent = {sh: "沪市", sz: "深市", bj: "北交所"}[symbol.slice(0, 2)];
  $("last").textContent = price(q.last);
  $("change").textContent = q.prev && q.last ? signed(delta) : "—";
  $("percent").textContent = percent(q);
  $("last").parentNode.className = "price " + color(delta);
  for (const key of ["open", "high", "low", "prev"]) {
    $(key).textContent = price(q[key]);
    $(key).className = q[key] > 0 ? color(q[key] - q.prev) : "";
  }
  $("volume").textContent = compact(q.volume) + "手";
  $("amount").textContent = compact(q.amount * 10000);
  $("source").className = mode === "stale" ? "stale" : "";
  $("source").textContent = data.source + " · " + ({live: "最新抓取", cache: "近期缓存", stale: "历史快照"})[mode];
  $("asof").textContent = "行情截至 " + date + "　抓取于 " + data.fetched_at.slice(0, 19).replace("T", " ");
  $("adjust").hidden = period === "minute";
  document.querySelectorAll("[data-period]").forEach(btn => btn.setAttribute("aria-pressed", period === btn.dataset.period));
  displayChart(data);
  if (period === "day") quotes.set(symbol, {name: data.name, date, mode, quote: q, trend: bars.slice(-24).map(b => b.close)});
  renderList();
  message(mode === "stale" ? "行情源暂时不可用，当前显示 " + date + " 的历史快照。" : "");
}

async function load(raw, period = "day", refresh = false) {
  request?.abort();
  const controller = request = new AbortController();
  $("refresh").disabled = true;
  message();
  const pending = setTimeout(() => message("正在获取 " + raw + " 行情…"), 650);
  try {
    const data = await get("/api/market?" + new URLSearchParams({symbol: raw, period}), controller.signal);
    if (controller.signal.aborted) return;
    if (current?.symbol !== data.symbol || refresh) headlines(data.symbol);
    current = data;
    render(data);
    if (refresh) refreshList();
    $("symbol").value = "";
    history.replaceState(null, "", "?symbol=" + code(data.symbol) + "&period=" + period);
  } catch (error) {
    if (!controller.signal.aborted) message(error instanceof TypeError ? "行情请求失败，请检查网络并刷新。" : error.message);
  } finally {
    clearTimeout(pending);
    if (request === controller) $("refresh").disabled = false;
  }
}
$("search-form").onsubmit = e => {
  e.preventDefault();
  load($("symbol").value.trim(), current?.period);
};
$("refresh").onclick = () => load(current?.symbol || defaults[0], current?.period, true);
$("periods").onclick = e => {
  if (e.target.dataset.period) load(current?.symbol || defaults[0], e.target.dataset.period);
};
const params = new URLSearchParams(location.search);
renderList();
load(params.get("symbol") || defaults[0], params.get("period") || "day").then(refreshList);
