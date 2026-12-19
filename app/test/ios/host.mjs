/* global fetch, console */
// Standalone loopback fixtures for disposable iOS simulator jobs only.
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import process from "node:process";
import assert from "node:assert/strict";
import { createServer } from "node:http";

const base = mkdtempSync(join(tmpdir(), "vaenyx-simulator-"));
const address = "http://127.0.0.1:3196";
const password = randomBytes(22).toString("hex");
const directory = (name) => {
  const path = join(base, name);
  mkdirSync(path);
  return path;
};
const child = spawn(process.execPath, ["apps/server/dist/index.js"], {
  env: {
    PATH: process.env.PATH,
    HOME: directory("home"),
    NODE_ENV: "production",
    VAENYX_HOST: "127.0.0.1",
    VAENYX_PORT: "3196",
    VAENYX_DATA_DIR: directory("db"),
    VAENYX_SECRETS_DIR: directory("secrets"),
    VAENYX_BACKUPS_DIR: directory("backups"),
    VAENYX_LOG_LEVEL: "silent",
    VAENYX_CODEX_COMMAND: "no-codex-in-simulator",
    VAENYX_CATALOGUE_URL: "http://127.0.0.1:3196/unused",
  },
  stdio: "ignore",
});
process.on("exit", () => child.kill());
process.on("SIGTERM", () => process.exit(0));
child.on("exit", () => process.exit(1));
const api = async (path, data) => {
  const reply = await fetch(address + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  assert.equal(reply.status, 200, path + " failed with " + reply.status);
  assert.equal((await reply.json()).authenticated, true);
};
for (let n = 0; n < 120; n++) {
  if ((await fetch(address + "/health").catch(() => null))?.ok) break;
  await delay(250);
}
const about = await (await fetch(address + "/v1/companion")).json();
assert.equal(about.edition, "core");
await api("/v1/setup", { name: "Alex", password });
await api("/v1/auth/login", { password });
assert.ok((await (await fetch(address)).text()).includes("<title>Vaenyx</title>"));
if (process.argv.includes("--verify")) {
  console.log("Isolated setup, owner login and Full discovery passed.");
  process.exit(0);
}
// The second endpoint is only a discovery fixture. Lite's real scoped
// start/claim/run and refusal paths are exercised by lite/phone.test.mjs.
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.equal(process.platform, "darwin");
const lite = createServer((request, response) => {
  if (request.method !== "GET" || request.url !== "/v1/companion") {
    response.writeHead(404).end();
    return;
  }
  console.log("Lite discovery received.");
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify({ product: "Vaenyx", edition: "lite", version: about.version }));
});
lite.listen(3197, "127.0.0.1", () => {
  writeFileSync(process.argv[2], password, { mode: 0o600, flag: "wx" });
  console.log("Ephemeral simulator hosts ready.");
});
