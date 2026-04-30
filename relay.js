const http = require("http");
const { Readable } = require("stream");

const TARGET_BASE = (process.env.TARGET_DOMAIN || "").replace(/\/$/, "");

const STRIP_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "forwarded",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
]);

const server = http.createServer(async (req, res) => {
  if (!TARGET_BASE) {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("Misconfigured: TARGET_DOMAIN is not set");
    return;
  }

  try {
    const baseUrl = new URL(TARGET_BASE);
    const targetUrl = new URL(req.url, baseUrl);

    const headers = {};
    let clientIp = null;

    for (const [key, value] of Object.entries(req.headers)) {
      const k = key.toLowerCase();
      if (STRIP_HEADERS.has(k)) continue;
      if (k.startsWith("x-nf-")) continue;
      if (k.startsWith("x-netlify-")) continue;

      if (k === "x-real-ip") {
        clientIp = value;
        continue;
      }

      if (k === "x-forwarded-for") {
        if (!clientIp) clientIp = value;
        continue;
      }

      headers[k] = value;
    }

    if (clientIp) headers["x-forwarded-for"] = clientIp;

    const method = req.method || "GET";
    const hasBody = !["GET", "HEAD"].includes(method);

    const fetchOptions = {
      method,
      headers,
      redirect: "manual",
    };

    if (hasBody) {
      fetchOptions.body = req;
      fetchOptions.duplex = "half";
    }

    const upstream = await fetch(targetUrl, fetchOptions);

    if (!res.headersSent) {
      res.writeHead(
        upstream.status,
        Object.fromEntries(upstream.headers.entries())
      );
    }

    if (upstream.body) {
      const nodeStream = Readable.fromWeb(upstream.body);
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    console.error(error);
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain" });
    }
    res.end("Bad Gateway: Relay Failed");
  }
});

const PORT = process.env.PORT || 8080;

server.listen(PORT, () => {
  console.log(`Relay server listening on port ${PORT}`);
});
