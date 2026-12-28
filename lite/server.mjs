import { planPath, planRequest, workSettings } from "../packages/suite-host/suite-route.mjs";
import { workPath, workRequest } from "../packages/suite-host/work-route.mjs";
import { phoneAccess } from "./phone.mjs";
import http from "node:http";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { createPairing } from "./pairing.mjs";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Buffer } from "node:buffer";
import process from "node:process";
import { sessions } from "./sessions.mjs";

const assets = {
  "/": "index.html",
  "/app.mjs": "app.mjs",
  "/views.mjs": "views.mjs",
  "/phone-ui.mjs": "phone-ui.mjs",
  "/qr.mjs": "qr.mjs",
  "/theme.css": "theme.css",
  "/foundation.css": "foundation.css",
  "/interactions.css": "interactions.css",
};
const types = { html: "text/html", css: "text/css", mjs: "text/javascript" };
const routes = new Map([
  ["/v1/lite/start", "POST"],
  ["/v1/lite/claim", "POST"],
  ["/v1/ai/run", "POST"],
  ["/v1/ai/health", "GET"],
  ["/v1/relay/routing", "GET"],
]);

export async function read(req, limit = 100000) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json")
    throw Error();
  const parts = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Error();
    parts.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(parts).toString("utf8"));
  if (!body || Array.isArray(body) || typeof body !== "object") throw Error();
  return body;
}

export function startLite({
  port = 3196,
  version,
  fetcher,
  now,
  showCode = () => {},
  workHost,
  suite,
} = {}) {
  const registry = sessions({ fetcher, now, version });
  const pairing = createPairing({ showCode, now });
  const info = { product: "Vaenyx", edition: "lite", version };
  const phones = phoneAccess({ registry, read, info });
  const server = http.createServer(
    { requestTimeout: 10000, headersTimeout: 8000 },
    async (req, res) => {
      const send = (code, body) => {
        res.writeHead(code, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
      );
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "no-referrer");
      try {
        const path = req.url,
          origin = req.headers.origin;
        const host = "127.0.0.1:" + server.address().port;
        if (
          req.headers.host !== host ||
          req.headers.forwarded ||
          req.headers["x-forwarded-for"] ||
          req.headers["x-forwarded-host"]
        )
          return send(403, { error: "local_only" });
        if (suite && path === planPath) {
          const out = await planRequest(suite, req, () => read(req));
          for (const [key, value] of Object.entries(out.headers))
            res.setHeader(key, value);
          return send(out.status, out.body);
        }
        if (req.method === "GET") {
          if (path === "/health") return send(200, { status: "ok" });
          if (path === "/v1/companion") return send(200, info);
          if (Object.hasOwn(assets, path)) {
            const file = assets[path];
            const data = readFileSync(
              new globalThis.URL("./ui/" + file, import.meta.url),
            );
            res.writeHead(200, {
              "content-type": types[file.split(".").pop()] + "; charset=utf-8",
            });
            return res.end(data);
          }
        }
        if (workHost && path === workPath && req.method === "POST") {
          const out = await workRequest(workHost, req, await read(req, 1024));
          return send(out.error ? 403 : 200, out);
        }
        if (path === "/pair" && req.method === "POST") {
          if (origin !== "http://" + host)
            return send(403, { error: "local_only" });
          const body = await read(req);
          const reply =
            body.action === "ready" ? pairing.ready() : pairing.pair(body.code);
          return send(reply.retryAfter ? 429 : 200, reply);
        }
        if (path === "/manage" && req.method === "POST") {
          if (
            origin !== "http://" + host ||
            !pairing.valid(req.headers.authorization)
          )
            return send(401, { error: "unauthorized" });
          const body = await read(req);
          if (!pairing.valid(req.headers.authorization))
            return send(401, { error: "unauthorized" });
          if (
            typeof body.action === "string" &&
            body.action.startsWith("phone-")
          ) {
            const valid = () => pairing.valid(req.headers.authorization);
            const phone = await phones.manage(body, valid);
            if (!valid()) return send(401, { error: "unauthorized" });
            return send(200, phone);
          }
          const managed =
            body.action !== "list" ? await registry.manage(body) : null;
          if (!pairing.valid(req.headers.authorization))
            return send(401, { error: "unauthorized" });
          return send(
            200,
            managed?.answer
              ? managed
              : {
                  ...registry.list(),
                  selected: managed?.selected,
                  work: workSettings(suite, req),
                },
          );
        }
        if (!routes.has(path)) return send(404, { error: "not_found" });
        if (
          !origin ||
          origin.length > 260 ||
          new globalThis.URL(origin).origin !== origin ||
          !/^(https:\/\/|http:\/\/127\.0\.0\.1:)/.test(origin) ||
          origin === "http://" + host
        )
          return send(403, { error: "invalid_origin" });
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Methods", routes.get(path));
        res.setHeader(
          "Access-Control-Allow-Headers",
          "Content-Type, Authorization",
        );
        if (req.method === "OPTIONS") {
          res.writeHead(204);
          return res.end();
        }
        if (req.method !== routes.get(path))
          return send(405, { error: "wrong_method" });
        const body = req.method === "POST" ? await read(req) : null;
        if (path === "/v1/lite/start")
          return send(200, registry.start(origin, body));
        if (path === "/v1/lite/claim")
          return send(200, registry.claim(origin, body));
        const token = req.headers.authorization?.match(
          /^Bearer ([a-zA-Z0-9_-]{43})$/,
        )?.[1];
        return send(200, await registry.request(origin, token, path, body));
      } catch (error) {
        const code =
          typeof error?.code === "string" &&
          /^(RELAY_[A-Z_0-9]+|[a-z_]+)$/.test(error.code)
            ? error.code
            : "invalid_request";
        return send(code === "unauthorized" ? 401 : 400, {
          error: code,
          execution_started: error?.unknown ?? null,
        });
      }
    },
  );
  const cleanup = globalThis.setInterval(registry.cleanup, 1000);
  cleanup.unref();
  server.once("close", () => {
    globalThis.clearInterval(cleanup);
    workHost?.close();
    suite?.close();
    phones.stop();
    registry.close();
  });
  server.listen(port, "127.0.0.1");
  return { server };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { version } = JSON.parse(
    readFileSync(new globalThis.URL("./version.json", import.meta.url)),
  );
  if (!process.stdout.isTTY)
    throw Error("Start Lite from an interactive console.");
  const { installedSuite } =
    await import("../packages/suite-host/installed.mjs");
  const root = resolve(
    process.env.VAENYX_LITE_TOOLS || import.meta.dirname,
    "..",
  );
  const { server } = startLite({
    suite: installedSuite("lite", version, root),
    version,
    showCode: (code) =>
      process.stdout.write(
        "\nPairing code (private, valid once for 3 minutes)\n    " +
          code +
          "\n",
      ),
  });
  const shutdown = () => {
    server.close();
    server.closeAllConnections();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  if (process.platform === "win32") process.once("SIGHUP", shutdown);
  server.on("error", (error) => {
    process.stderr.write(
      error.code === "EADDRINUSE"
        ? "Lite port is in use. Check your existing Lite window.\n"
        : "Lite could not start.\n",
    );
    process.exitCode = 1;
  });
  server.once("listening", () => {
    process.stdout.write(
      "Vaenyx Lite " + version + "   http://127.0.0.1:3196/\n",
    );
    if (process.platform === "win32" && process.argv.includes("--open")) {
      // Only the user-launched Windows shortcut opens one ordinary browser tab.
      spawn(
        resolve(process.env.SystemRoot, "System32", "rundll32.exe"),
        ["url.dll,FileProtocolHandler", "http://127.0.0.1:3196/"],
        { windowsHide: true, stdio: "ignore", shell: false },
      ).on("error", () =>
        process.stdout.write("Open the address above in your browser.\n"),
      );
    }
  });
}
