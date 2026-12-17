// Run node site/build.mjs first, then node tests/worker.mjs. No network needed.
import assert from "node:assert/strict";
import worker from "../dist/server/index.js";

async function get(path, status = 200) {
  const response = await worker.fetch(new Request("https://example.org" + path));
  assert.equal(response.status, status);
  return response.json();
}

const qt = Array(38).fill("0");
qt[1] = "测试";
qt[2] = "601318";
const day = Array.from({length: 20}, (_,i) =>
  [`2026-01-${String(i + 1).padStart(2, "0")}`, i+1, i+1, i+1, i+1, 10]);
const raw = {qt: {sh601318: qt}, day, data: {date: "20261217", data: ["0930 10 12 12000", "0931 11 15 15300", "1501 10 17 17300"]}};
const item = {url: "https://finance.eastmoney.com/a/1.html", title: "<em>测试</em>新闻", content: "甲&nbsp;乙"};
globalThis.fetch = async url => {
  if (url.includes("eastmoney.com")) return new Response("finScope(" + JSON.stringify({
    code: 0, result: {cmsArticleWebOld: [item, item, {url: "https://example.org/"}]},
  }) + ")");
  if (url.includes("sh601318")) return Response.json({data: {sh601318: raw}});
  throw new Error("offline test");
};

await get("/api/market?symbol=SZ600519", 400);
await get("/api/market?symbol=600519&period=xyz", 400);
const {bars, mode} = await get("/api/market?symbol=601318.SH");
assert.equal(mode, "live");
assert.equal(bars[3].ma5, null);
assert.equal(bars[4].ma5, 3);
assert.equal(bars[18].lower, null);
assert.equal(bars[19].ma20, 10.5);
assert.equal(bars[19].upper, 22.0326);
assert.equal(bars[19].lower, -1.0326);
assert.deepEqual([bars[1].dif, bars[1].dea, bars[1].macd], [0.0798, 0.016, 0.1276]);
assert.equal((await get("/api/market?symbol=SH601318&preview=1")).mode, "cache");
const minute = await get("/api/market?symbol=601318&period=minute");
assert.deepEqual(minute.bars.map(b => b.volume), [12, 3]);
const news = await get("/api/news?q=600519");
assert.equal(news.duplicates, 1);
assert.equal(news.discarded, 1);
assert.equal(news.items[0].title, "测试新闻");
assert.equal(news.items[0].summary, "甲 乙");
for (const period of ["day", "m5", "minute"]) {
  const fallback = await get("/api/market?symbol=600519&period=" + period);
  assert.equal(fallback.mode, "stale");
  assert.equal(fallback.period, period);
  assert.ok(fallback.bars.length);
}
await get("/api/market?symbol=601398", 502);
console.log("PASS: Worker quotes, indicators, news, cache and offline fallback");
