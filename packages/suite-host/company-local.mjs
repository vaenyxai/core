// Dedicated company host. No access to the personal database, CLI or Relay.
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { setPriority } from "node:os";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { companyChannel } from "./company-api.mjs";
import { createCompanyHost } from "./company-control.mjs";
import { listenCompany, port } from "./company-route.mjs";
import { initializeBinding, sealedStore } from "./company-vault.mjs";

const proc = globalThis.process;
const model = "Qwen3-4B-Q4_K_M";
const endpoint = "http://127.0.0.1:18473";
const check = (ok) => { if (!ok) throw Error("Local company host unavailable"); };
let stopped = false;
let engine, server;
function stop() {
  stopped = true;
  server?.close();
  if (engine && engine.exitCode === null) engine.kill();
}
proc.once("exit", stop);
proc.once("SIGINT", stop);
proc.once("SIGTERM", stop);

async function launch(runtime) {
  const secret = randomBytes(32).toString("hex");
  const headers = { Authorization: "Bearer " + secret };
  async function ready() {
    check(!stopped && engine?.exitCode === null && engine.pid);
    const response = await globalThis.fetch(endpoint + "/v1/models", {
      redirect: "error", headers, signal: globalThis.AbortSignal.timeout(3000),
    });
    check(response.ok && (await response.json()).data?.some(m => m.id === model));
    return true;
  }
  async function invoke(url, options) {
    check(url === endpoint + "/v1/chat/completions" && options.method === "POST");
    await ready();
    return globalThis.fetch(url, { ...options, redirect: "error", headers: { ...options.headers, ...headers } });
  }
  const { SystemRoot, TEMP, TMP } = proc.env;
  engine = spawn(resolve(runtime,"bin","llama-server.exe"),[
    "--model", resolve(runtime, model+".gguf"), "--alias",model,
    "--offline","--host","127.0.0.1","--port","18473","--threads","3",
    "--threads-batch","3","--parallel","1","--poll","0","--ctx-size","8192",
    "--no-webui","--no-webui-mcp-proxy","--no-cache-prompt","--no-slots",
    "--no-mmproj","--log-disable","--reasoning","off","--temp","0","--seed","321",
  ],{cwd:resolve(runtime,"bin"),windowsHide:true,stdio:"ignore",
    env:{SystemRoot,TEMP,TMP,LLAMA_API_KEY:secret}});
  engine.once("error",stop);
  engine.once("exit",stop);
  if (engine.pid) setPriority(engine.pid,10);
  for(let tries=0;!stopped;tries++){
    try { await ready(); break; } catch { check(tries<90); await wait(1000); }
  }
  check(!stopped);
  return { model, baseUrl: endpoint + "/v1", ready, invoke };
}

async function run() {
  const [, , file, mode, runtime] = proc.argv;
  check(proc.platform === "win32" && file && ["initialize", "start"].includes(mode));
  const location = resolve(file);
  if (mode === "initialize") {
    const input = readFileSync(0);
    try {
      await initializeBinding(location, JSON.parse(input.toString("utf8")));
    } finally { input.fill(0); }
  }
  const binding = sealedStore(location).read();
  companyChannel(binding);
  const store = sealedStore(location + ".connections");
  // Acquire the loopback port before launching an engine or advertising a key.
  let host;
  server = await listenCompany(binding.origin, body =>
    host ? host.control(body) : { ok: false, error: "busy" }, port, () => host?.online());
  const local = runtime ? await launch(resolve(runtime)) : undefined;
  host = createCompanyHost({ binding, store, local });
  let delay = 0;
  while (!stopped) {
    try {
      const busy = await host.next();
      delay = busy ? 0 : Math.min(10000, delay + 1500);
    } catch {
      delay = 15000;
    }
    if (delay) await wait(delay);
  }
}

try { await run(); }
catch { proc.exitCode = 1; }
finally { stop(); }
if (!proc.exitCode) proc.exitCode = 1;
