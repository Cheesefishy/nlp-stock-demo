import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve, extname } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => readFileSync(join(root, ...parts), "utf8");
const mime = {".html": "text/html", ".css": "text/css", ".js": "text/javascript"};
const assets = {};
for (const name of ["index.html", "style.css", "app.js", "chart.js", "news.html", "news.css", "news.js"]) {
  assets["/" + name] = [mime[extname(name)] + "; charset=utf-8", read("frontend", name)];
}
const snapshots = {};
for (const name of readdirSync(join(root, "backend", "snapshots"))) {
  if (name.endsWith(".json")) snapshots[name.slice(0, -5)] = JSON.parse(read("backend", "snapshots", name));
}
const output = join(root, "dist", "server");
mkdirSync(output, {recursive: true});
writeFileSync(join(output, "index.js"), [
  "const ASSETS = " + JSON.stringify(assets) + ";",
  "const SNAPSHOTS = " + JSON.stringify(snapshots) + ";",
  ...["market.mjs", "news.mjs", "worker.mjs"].map(name => read("site", name)),
].join("\n"));
console.log("Built dist/server/index.js");
