import { Buffer } from "node:buffer";
import { constants, createDecipheriv, generateKeyPairSync, privateDecrypt } from "node:crypto";
import { createServer } from "node:http";

export const path = "/v1/work/company";
export const port = 18474;
export const providers = Object.freeze(["gemini", "openai", "anthropic", "local"]);
const operations = ["connect", "change", "test", "refresh", "disconnect"];
const present = (value, keys) => value && typeof value === "object" &&
  !Array.isArray(value) && Object.keys(value).length === keys.length &&
  keys.every(k => Object.hasOwn(value, k));

export function validControl(body) {
  const secret = body?.provider !== "local" && ["connect", "change"].includes(body?.operation);
  return present(body, ["ticket", "operation", "provider", ...(secret ? ["apiKey"] : [])]) &&
    typeof body.ticket === "string" && /^[\w-]{43}$/.test(body.ticket) &&
    providers.includes(body.provider) && operations.includes(body.operation) &&
    (!secret || present(body.apiKey, ["key", "iv", "data"]));
}

function decode(value, min, max = min) {
  if (typeof value === "string" && value.length <= 4 * Math.ceil(max / 3)) {
    const result = Buffer.from(value, "base64");
    if (result.length >= min && result.length <= max && result.toString("base64") === value) return result;
  }
  throw Error("invalid_envelope");
}

// Suite returns this public key to a verified Owner only. A different process
// taking over the port cannot read a key encrypted to the previous process.
export function ephemeralEnvelope() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    open({ ticket, operation, provider, apiKey }) {
      const iv = decode(apiKey.iv, 12);
      const bytes = decode(apiKey.data, 17, 4112);
      const key = privateDecrypt({
        key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256",
      }, decode(apiKey.key, 256));
      let clear;
      try {
        const cipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
        cipher.setAAD(Buffer.from(JSON.stringify([ticket, operation, provider])));
        cipher.setAuthTag(bytes.subarray(-16));
        clear = cipher.update(bytes.subarray(0, -16));
        cipher.final();
        const value = clear.toString("utf8");
        if (!/^[!-~]{1,4096}$/.test(value)) throw Error("invalid_envelope");
        return value;
      } finally {
        key.fill(0);
        clear?.fill(0);
      }
    },
  };
}

function allowed(req, origin) {
  const h = req.headers;
  return req.socket.remoteAddress === "127.0.0.1" &&
    req.headersDistinct.host?.length === 1 && req.headersDistinct.origin?.length === 1 &&
    h.host === "127.0.0.1:" + req.socket.localPort && req.url === path &&
    h.origin === origin && !Object.keys(h).some(name =>
      /^(?:cookie$|authorization$|forwarded$|via$|proxy-authorization$|x-real-ip$|x-forwarded-|tailscale-|cf-|content-encoding$)/i.test(name));
}

export function listenCompany(origin, control, listenPort = port, online = () => false) {
  const url = new globalThis.URL(origin);
  if (url.origin !== origin || url.protocol !== "https:") throw Error("invalid_origin");
  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 10000, headersTimeout: 5000 },
    async (req, res) => {
      const reply = (status, body) => {
        res.writeHead(status, {
          "Cache-Control": "no-store", "Content-Type": "application/json",
          "X-Content-Type-Options": "nosniff", Vary: "Origin",
        });
        res.end(body && JSON.stringify(body));
      };
      const deny = () => reply(403, { ok: false, error: "denied" });
      if (!allowed(req, origin)) return deny();
      res.setHeader("Access-Control-Allow-Origin", origin);
      const h = req.headers;
      // No credentials, identity, inventory or error detail on the liveness probe.
      if (req.method === "HEAD") return reply(online() ? 204 : 503);
      if (req.method === "OPTIONS") {
        if (h["access-control-request-method"] !== "POST" ||
          h["access-control-request-headers"]?.trim().toLowerCase() !== "content-type") return deny();
        res.setHeader("Access-Control-Allow-Methods", "POST");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        res.setHeader("Access-Control-Allow-Private-Network", "true");
        return reply(204);
      }
      if (req.method !== "POST" || req.headersDistinct["content-type"]?.length !== 1 ||
        h["content-type"]?.split(";")[0] !== "application/json" ||
        Number(h["content-length"]) > 8192) return deny();
      try {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 8192) return deny();
          chunks.push(chunk);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!validControl(body)) return deny();
        const result = await control(body);
        return reply(200, result);
      } catch { return deny(); }
    });
  server.maxConnections = 12;
  server.setTimeout(45000, socket => socket.destroy());
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(listenPort, "127.0.0.1", () => resolve(server));
  });
}
