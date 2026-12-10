import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const frontend = join(root, "frontend");
const html = readFileSync(join(frontend, "market.html"), "utf8").replace(
  '<script src="app.js"></script>',
  '<script>window.FINSCOPE_API_URL = location.origin;</script><script src="app.js"></script>',
);
const assets = {
  "/": ["text/html; charset=utf-8", html],
  "/index.html": ["text/html; charset=utf-8", html],
  "/style.css": ["text/css; charset=utf-8", readFileSync(join(frontend, "style.css"), "utf8")],
  "/app.js": ["text/javascript; charset=utf-8", readFileSync(join(frontend, "app.js"), "utf8")],
};
const worker = readFileSync(join(root, "site", "worker.mjs"), "utf8");
const output = join(root, "dist", "server");
mkdirSync(output, { recursive: true });
writeFileSync(join(output, "index.js"), `const ASSETS = ${JSON.stringify(assets)};\n${worker}`);
console.log("Built dist/server/index.js");
