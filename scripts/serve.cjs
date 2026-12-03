const http = require("http");
const fs = require("fs");
const path = require("path");

const runFile = require("node:util").promisify(require("node:child_process").execFile);

const root = path.resolve(__dirname, "..");
const port = Number(process.env.PORT || 4173);
const types = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".zip": "application/zip",
  ".woff2": "font/woff2",
};

http.createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const target = path.resolve(root, relative);
  if (!target.startsWith(root + path.sep)) {
    response.writeHead(403).end("Forbidden");
    return;
  }
  if (relative === "downloads/ai-arcade-classroom.zip") {
    try {
      await runFile("python3", [path.join(root, "scripts/pack-classroom.py")]);
    } catch {
      response.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" }).end("Creating the classroom ZIP requires Python 3.");
      return;
    }
  }
  fs.readFile(target, (error, body) => {
    if (error) {
      response.writeHead(error.code === "ENOENT" ? 404 : 500).end(error.code || "Error");
      return;
    }
    response.writeHead(200, { "Content-Type": types[path.extname(target)] || "application/octet-stream" });
    response.end(body);
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`ML Arcade Labs: http://127.0.0.1:${port}/`);
});
