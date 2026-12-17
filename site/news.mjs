function cleanText(value) {
  const entities = {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…"};
  return value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/?(?:br|p|div|li|tr)\b[^>]*>/gi, " ").replace(/<[^>]*>/g, "")
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (part, code) => {
      if (code[0] !== "#") return entities[code] ?? part;
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return n <= 0x10ffff ? String.fromCodePoint(n) : "";
    }).replace(/[\u200B-\u200F\uFEFF]/g, "").replace(/\s+/g, " ").trim();
}

async function fetchNews(query) {
  const type = "cmsArticleWebOld";
  const params = {uid: "", keyword: query, type: [type], client: "web", clientType: "web", clientVersion: "curr",
    params: {[type]: {searchScope: "default", sort: "default", pageIndex: 1, pageSize: 10, preTag: "<em>", postTag: "</em>"}}};
  const url = "https://search-api-web.eastmoney.com/search/jsonp?cb=finScope&param=" + encodeURIComponent(JSON.stringify(params));
  const raw = await getSource(url, "https://so.eastmoney.com/");
  const payload = JSON.parse(/^finScope\((.*)\)\s*;?$/s.exec(raw.trim())[1]);
  const rows = payload.result[type];
  if (payload.code !== 0 || !Array.isArray(rows)) throw new Error("News unavailable");
  const seen = new Set(), items = [];
  let duplicates = 0, discarded = 0;
  for (const row of rows) {
    let link;
    try { link = new URL(row.url); } catch { discarded++; continue; }
    const title = cleanText(row.title || "");
    if (!title || !/^https?:$/.test(link.protocol) || !/(^|\.)eastmoney\.com$/.test(link.host)) {
      discarded++;
      continue;
    }
    const url = "https://" + link.host + link.pathname;
    const keys = ["url:" + url, "title:" + title.normalize("NFKC").toLowerCase()];
    if (row.code) keys.push("id:" + row.code);
    if (keys.some(k => seen.has(k))) { duplicates++; continue; }
    keys.forEach(k => seen.add(k));
    items.push({article_id: String(row.code || ""), url, title, summary: cleanText(row.content || ""),
      raw_title: row.title, raw_summary: row.content || "", published_at: row.date || "", publisher: cleanText(row.mediaName || "")});
  }
  if (rows.length && !items.length) throw new Error("Unreadable news");
  return {query, items, received: rows.length, duplicates, discarded, fetched_at: beijingTime(), source: "东方财富网"};
}

async function newsApi(params) {
  let q = (params.get("q") || "").normalize("NFKC").trim().replace(/\s+/g, " ");
  q = q.replace(/^(?:sh|sz|bj)(\d{6})$|^(\d{6})\.(?:sh|sz|bj)$/i, "$1$2");
  if (!/^[\p{L}\p{N} .·+&-]{1,40}$/u.test(q) || !/[\p{L}\p{N}]/u.test(q)) {
    return json(400, {error: "请输入 6 位 A 股代码或 1–40 字的搜索关键词"});
  }
  try {
    return json(200, await cached("news:" + q, 180000, () => fetchNews(q)));
  } catch {
    return json(502, {error: "东方财富新闻暂时无法获取"});
  }
}
