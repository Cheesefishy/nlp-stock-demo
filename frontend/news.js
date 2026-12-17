const form = document.querySelector("#search-form");
const input = document.querySelector("#query");
const submit = document.querySelector("#submit");
const message = document.querySelector("#message");
const results = document.querySelector("#results");
const workspace = document.querySelector("#workspace");
const empty = document.querySelector("#empty");
const list = document.querySelector("#article-list");
const link = document.querySelector("#article-link");
const modes = { live: "实时抓取", cache: "近期缓存", stale: "历史快照" };
let activeRequest;

function setText(id, value) {
  document.getElementById(id).textContent = value;
}

function showMessage(text, kind = "") {
  message.textContent = text;
  message.className = `message ${kind}`;
}

function showRaw(id, value) {
  const parts = (value || "暂无").split(/(<\/?em>)/gi).map((part, index) => {
    if (index % 2 === 0) return document.createTextNode(part);
    const token = document.createElement("span");
    token.className = "raw-tag";
    token.textContent = part;
    return token;
  });
  document.getElementById(id).replaceChildren(...parts);
}

function selectArticle(article, button) {
  list.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-pressed", "true");
  setText("article-title", article.title);
  setText("article-meta", [article.publisher, article.published_at].filter(Boolean).join(" · "));
  showRaw("raw-title", article.raw_title);
  showRaw("raw-summary", article.raw_summary);
  setText("clean-title", article.title);
  setText("clean-summary", article.summary || "暂无");
  link.href = article.url;
}

function render(snapshot) {
  const { items, query, mode, fetched_at, received, duplicates, discarded } = snapshot;
  if (/^\d{6}$/.test(query)) document.querySelector("#market-link").href = "/?symbol=" + query;
  setText("received", received);
  setText("duplicates", duplicates);
  setText("discarded", discarded);
  setText("stored", items.length);
  setText("mode", modes[mode]);
  document.getElementById("mode").dataset.mode = mode;
  const time = document.getElementById("fetched-at");
  time.dateTime = fetched_at;
  time.textContent = fetched_at.slice(0, 19).replace("T", " ") + " · 北京时间";
  setText("feed-count", `${items.length} 条`);

  list.replaceChildren();
  for (const article of items) {
    const entry = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-pressed", "false");
    const title = document.createElement("strong");
    title.textContent = article.title;
    const meta = document.createElement("span");
    meta.textContent = [article.publisher, article.published_at.slice(0, 10)].filter(Boolean).join(" · ");
    button.append(title, meta);
    button.addEventListener("click", () => selectArticle(article, button));
    entry.append(button);
    list.append(entry);
    if (items[0] === article) selectArticle(article, button);
  }

  workspace.hidden = items.length === 0;
  empty.hidden = items.length !== 0;
  results.hidden = false;
  if (mode === "stale") {
    showMessage(`东方财富暂不可用，正在展示「${query}」的历史快照。`, "warning");
  } else {
    showMessage(`「${query}」的检索结果`);
  }
}

async function lookup() {
  activeRequest?.abort();
  const query = input.value.trim();
  results.hidden = true;
  if (!query) {
    submit.disabled = false;
    showMessage("请输入股票代码或关键词。", "error");
    return;
  }
  const request = new AbortController();
  activeRequest = request;
  submit.disabled = true;
  showMessage(`正在检索「${query}」…`);
  try {
    const response = await fetch(`/api/news?q=${encodeURIComponent(query)}`, { signal: request.signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
    if (!request.signal.aborted) render(data);
  } catch (error) {
    if (request.signal.aborted) return;
    const text = error instanceof TypeError ? "无法连接 FinScope，请检查本地服务是否已启动。" : error.message;
    showMessage(text, "error");
  } finally {
    if (activeRequest === request) submit.disabled = false;
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  lookup();
});
document.querySelectorAll("[data-query]").forEach((button) => {
  button.addEventListener("click", () => {
    input.value = button.dataset.query;
    lookup();
  });
});
input.value = new URLSearchParams(location.search).get("q") || "600519";
lookup();
