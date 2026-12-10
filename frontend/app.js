const sameOrigin = !window.FINSCOPE_API_URL && location.pathname === "/market.html";
const API_BASE = window.FINSCOPE_API_URL || (sameOrigin ? location.origin : "http://localhost:8000");
document.querySelector("#news-link").hidden = !sameOrigin;
const form = document.querySelector("#search-form");
const input = document.querySelector("#symbol");
const button = document.querySelector("#submit");
const result = document.querySelector("#result");
const message = document.querySelector("#message");

function showMessage(text, kind = "info") {
  message.textContent = text;
  message.className = `message ${kind}`;
}

function makeChart(values, positive) {
  const svg = document.querySelector("#chart");
  const low = Math.min(...values);
  const high = Math.max(...values);
  const range = high - low || 1;
  const points = values.map((value, index) => {
    const x = index * 800 / (values.length - 1);
    const y = 155 - (value - low) / range * 125;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const color = positive ? "#92efb0" : "#ff9b91";
  const id = "chart-fill";
  svg.innerHTML = `<defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity=".26"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="M0 180 L${points.join(" L")} L800 180 Z" fill="url(#${id})"/><polyline points="${points.join(" ")}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/><circle cx="800" cy="${points.at(-1).split(",")[1]}" r="5" fill="${color}"/>`;
}

async function lookup() {
  const symbol = input.value.trim().toUpperCase();
  input.value = symbol;
  if (!/^[A-Z0-9]{1,12}$/.test(symbol)) {
    result.hidden = true;
    showMessage("请输入 1–12 位英文字母或数字的股票代码。", "error");
    return;
  }
  button.disabled = true;
  showMessage(`正在查询 ${symbol}…`);
  try {
    const response = await fetch(`${API_BASE}/api/stock?symbol=${encodeURIComponent(symbol)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `请求失败 (${response.status})`);
    document.querySelector("#company").textContent = data.name;
    document.querySelector("#ticker").textContent = data.symbol;
    document.querySelector("#market").textContent = data.market;
    document.querySelector("#price").textContent = new Intl.NumberFormat("en-US", {style: "currency", currency: data.currency}).format(data.price);
    const change = document.querySelector("#change");
    change.textContent = `${data.change >= 0 ? "+" : ""}${data.change.toFixed(2)}  (${data.change_percent >= 0 ? "+" : ""}${data.change_percent.toFixed(2)}%)`;
    change.className = `change ${data.change >= 0 ? "positive" : "negative"}`;
    document.querySelector("#previous").textContent = new Intl.NumberFormat("en-US", {style: "currency", currency: data.currency}).format(data.previous_close);
    document.querySelector("#notice").textContent = data.notice;
    makeChart(data.history, data.change >= 0);
    result.hidden = false;
    showMessage(`已从后端取得 ${symbol} 的演示数据。`, "success");
  } catch (error) {
    result.hidden = true;
    showMessage(error instanceof TypeError ? "无法连接后端。请确认 API 已在 8000 端口启动。" : error.message, "error");
  } finally {
    button.disabled = false;
  }
}

form.addEventListener("submit", (event) => { event.preventDefault(); lookup(); });
document.querySelectorAll("[data-symbol]").forEach((chip) => chip.addEventListener("click", () => { input.value = chip.dataset.symbol; lookup(); }));
lookup();
