"use strict";
/**
 * Minimal HTTP server — used to test the Brimble pipeline end-to-end.
 * Railpack detects this as a Node.js app and builds it without a Dockerfile.
 * Uses CommonJS (require) so it works on any Node version without package.json flags.
 */

const http = require("http");
const os = require("os");

const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  const body = JSON.stringify(
    {
      message: "Hello from Brimble sample app!",
      hostname: os.hostname(),
      uptime: process.uptime().toFixed(1) + "s",
      node: process.version,
      env: process.env.NODE_ENV || "development",
      timestamp: new Date().toISOString(),
    },
    null,
    2
  );

  res.writeHead(200, {
    "Content-Type": "application/json",
    "X-Powered-By": "Brimble Pipeline",
  });
  res.end(body);
});

server.listen(PORT, () => {
  console.log("Sample app listening on port " + PORT);
});
