import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.DEN_PORT || 4173);
const mime = new Map([
  [".html", "text/html; charset=utf-8"], [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"], [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"], [".webmanifest", "application/manifest+json"],
  [".svg", "image/svg+xml"], [".pdf", "application/pdf"], [".wasm", "application/wasm"], [".ttf", "font/ttf"]
]);

http.createServer((req, res) => {
  if (!(["GET", "HEAD"].includes(req.method))) { res.writeHead(405).end(); return; }
  let requestPath;
  try { requestPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname); }
  catch { res.writeHead(400).end(); return; }
  if (requestPath === "/") requestPath = "/index.html";
  const filePath = path.resolve(root, `.${requestPath}`);
  if (!(filePath === root || filePath.startsWith(root + path.sep))) { res.writeHead(403).end(); return; }
  fs.stat(filePath, (statError, stat) => {
    if (statError || !stat.isFile()) { res.writeHead(404).end("Not found"); return; }
    const headers = {"Content-Type": mime.get(path.extname(filePath)) || "application/octet-stream", "Accept-Ranges":"bytes", "X-Content-Type-Options":"nosniff"};
    const range = req.headers.range;
    if (range && path.extname(filePath) === ".pdf") {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!match) { res.writeHead(416, {"Content-Range":`bytes */${stat.size}`}).end(); return; }
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (start >= stat.size || start > end) { res.writeHead(416, {"Content-Range":`bytes */${stat.size}`}).end(); return; }
      headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
      headers["Content-Length"] = String(end - start + 1);
      res.writeHead(206, headers);
      if (req.method === "HEAD") { res.end(); return; }
      fs.createReadStream(filePath, {start, end}).pipe(res);
      return;
    }
    headers["Content-Length"] = String(stat.size);
    res.writeHead(200, headers);
    if (req.method === "HEAD") { res.end(); return; }
    fs.createReadStream(filePath).pipe(res);
  });
}).listen(port, "127.0.0.1", () => console.log(`DEN is available at http://localhost:${port}`));

