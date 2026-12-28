import { fork } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import process from "node:process";
import assert from "node:assert/strict";

const root = resolve(import.meta.dirname, "../..");
const endpoint = "/v1/work/openai/app-server";

export async function fixture(t, edition, tasks, createOfflineHost) {
  const dir = mkdtempSync(resolve(tmpdir(), "vaenyx-multi-test-"));
  const exits = [],
    workers = [],
    tickets = new Map(),
    blocked = new Set();
  const base = edition === "core" ? "../../" : "../../lite/dist/";
  const { createHost } = await import(base + "packages/suite-host/host.mjs");
  const { transport } = await import(base + "lite/codex-pipe.mjs");
  const { openPersonal } = await import(base + "lite/personal.mjs");
  let now = 1000;
  const roles = new Map(
    tasks ?? [
      ["chat", "summary"],
      ["estimate", "extract"],
      ["mail", "draft"],
    ],
  );
  const allowed = (g) =>
    g.active &&
    g.seat &&
    g.permission &&
    (g.app !== "chat" || g.member === "user0") &&
    roles.get(g.app) === g.method &&
    !blocked.has(g.company + "/" + g.member) &&
    (!g.job || !blocked.has(g.company + "/" + g.member + "/" + g.job));
  const authority = {
    now: () => now,
    allowed,
    consume(key) {
      const ticket = tickets.get(key);
      tickets.delete(key);
      return ticket && now < ticket.deadline ? ticket.grant : null;
    },
  };
  const connection = createOfflineHost
    ? await createOfflineHost({ base, workers, exits, dir, authority })
    : createHost({
        ...authority,
        async open(generation) {
          const cwd = mkdtempSync(resolve(dir, "worker-"));
          const child = fork(resolve(import.meta.dirname, "worker.mjs"), [], {
            cwd,
            windowsHide: true,
            silent: true,
            execArgv: [],
            env: {
              NODE_ENV: "test",
              SystemRoot: process.env.SystemRoot,
              HOME: cwd,
              USERPROFILE: cwd,
              TMP: cwd,
              TEMP: cwd,
              CODEX_HOME: cwd,
            },
          });
          const exit = once(child, "close");
          exits.push(exit);
          const pipe = transport(child, cwd);
          const w = {
            child,
            cwd,
            exit,
            generation,
            started: 0,
            async signal(action, value) {
              const signal = AbortSignal.timeout(5000);
              const ack = once(child, "message", { signal });
              child.send({ action, value });
              let [message] = await ack;
              while (message.started)
                [message] = await once(child, "message", { signal });
              assert.equal(message.ack, action);
            },
          };
          child.on("message", (m) => {
            if (m.started) w.started++;
          });
          workers.push(w);
          const login = await openPersonal(
            { capability: "text_analysis", version: "test" },
            () => pipe,
          );
          return {
            close: login.close,
            async connect() {
              // stdout and the test control pipe are independent.
              for (let i = 0; i < 100; i++) {
                try {
                  return await login.connect();
                } catch (e) {
                  if (e.code !== "codex_sign_in_pending") throw e;
                  await delay(5);
                }
              }
              throw Error("No matching completion event");
            },
            quota: async () =>
              (await pipe.call("account/rateLimits/read")).windows,
          };
        },
      });
  const host = createOfflineHost ? connection.host : connection;
  let stop;
  t.after(async () => {
    host.close();
    for (const { child } of workers)
      if (child && child.exitCode === null && !child.killed) child.kill();
    await Promise.all(exits);
    await stop?.();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  process.env.NODE_ENV = "test";
  let server;
  if (edition === "lite") {
    const { startLite } = await import("../../lite/dist/lite/server.mjs");
    ({ server } = startLite({
      port: 0,
      version: "test",
      workHost: host,
      suite: connection.suite,
    }));
    stop = () => new Promise((resolve) => server.close(resolve));
    await once(server, "listening");
  } else {
    const data = resolve(dir, "data");
    mkdirSync(data);
    cpSync(resolve(root, "sample-library"), resolve(dir, "library"), {
      recursive: true,
    });
    Object.assign(process.env, {
      VAENYX_DATA_DIR: data,
      VAENYX_SECRETS_DIR: resolve(dir, "secrets"),
      VAENYX_BACKUPS_DIR: resolve(dir, "backups"),
      VAENYX_CLAUDE_HOME: resolve(dir, "auth"),
      VAENYX_LIBRARY_DIR: resolve(dir, "library/methods"),
      VAENYX_ROUTINES_DIR: resolve(dir, "library/routines"),
    });
    const { buildApp } = await import("../../apps/server/dist/app.js");
    const { loadConfig } = await import("../../apps/server/dist/config.js");
    const app = await buildApp(
      {
        ...loadConfig(),
        mode: "test",
        port: 0,
        updateProbe: true,
        logLevel: "silent",
        webDistDirectory: resolve(dir, "no-web"),
        localFileAllowlistPath: undefined,
        catalogueBaseUrl: "https://example.invalid",
        publishServiceUrl: null,
      },
      host,
      connection.suite,
    );
    stop = () => app.close();
    await app.listen({ host: "127.0.0.1", port: 0 });
    server = app.server;
  }
  const url = "http://127.0.0.1:" + server.address().port;
  const info = await (await fetch(url + "/v1/companion")).json();
  assert.equal(info.edition, edition);
  const issue = (u, op, job, options = {}) => {
    const key = "Bearer vxw1." + randomBytes(32).toString("base64url");
    const grant = {
      engine: "openai-app-server",
      active: true,
      seat: true,
      permission: true,
      sessionExpires: 500000,
      project: "demo",
      revision: "v1",
      model: "fictional-text",
      ...u,
      op,
      job,
      input:
        op === "submit"
          ? JSON.stringify({
              sample: u.member + "-" + u.app,
              source: "demo-v1",
            })
          : undefined,
      ...options,
    };
    if (createOfflineHost) {
      const ticket = connection.issue(grant);
      assert(ticket);
      return ticket;
    }
    tickets.set(key, { deadline: now + 60000, grant });
    return key;
  };
  async function send(authorization, body, origin = url, extra = {}) {
    const res = await fetch(url + endpoint, {
      method: "POST",
      headers: {
        authorization,
        origin,
        "content-type": "application/json",
        ...extra,
      },
      body: JSON.stringify(body),
    });
    assert.equal(res.headers.get("cache-control"), "no-store");
    const out = await res.json();
    assert.equal(res.status, out.error ? 403 : 200);
    assert.doesNotMatch(
      JSON.stringify(out),
      /example.invalid|DEMO-0000|Bearer |access_token|userCode/,
    );
    return out;
  }
  const request = (u, op, job, options) =>
    send(issue(u, op, job, options), { op, job, generation: u.generation });
  async function begin(u) {
    const out = await request(
      { ...u, generation: undefined },
      "begin",
      undefined,
      { consent: true },
    );
    assert.equal(out.state, "awaiting_user");
    u.generation = out.generation;
    return workers.find((w) => w.generation === out.generation);
  }
  async function confirm(u, w) {
    await w.signal("approve");
    assert.equal((await request(u, "confirm")).state, "ready");
  }
  return {
    url,
    workers,
    request,
    send,
    issue,
    begin,
    confirm,
    blocked,
    sweep() {
      host.sweep();
    },
    advance(ms) {
      now += ms;
      host.sweep();
    },
  };
}

export function member(n) {
  const [app, method] =
    n === 0
      ? ["chat", "summary"]
      : n === 1
        ? ["estimate", "extract"]
        : ["mail", "draft"];
  return {
    company: "company",
    member: "user" + n,
    session: randomBytes(32).toString("base64url"),
    app,
    method,
  };
}
export async function until(probe) {
  for (let i = 0; i < 250; i++) {
    const result = await probe();
    if (result) return result;
    await delay(20);
  }
  assert.fail("Timed out waiting for the expected state");
}
