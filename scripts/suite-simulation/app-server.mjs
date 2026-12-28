// Optional offline executable check. Uses a genuine Codex binary and a
// loopback-only Responses fixture. No real registration, credentials or model.
import { rehearsal } from "./issuer.mjs";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { resolve, isAbsolute } from "node:path";
import { mkdtempSync } from "node:fs";
import assert from "node:assert/strict";
import process from "node:process";
import { fixture, member, until } from "./fixture.mjs";

function finish(res, model, text) {
  const id = "resp_" + randomUUID();
  const item = {
    type: "message",
    id: "msg_" + randomUUID(),
    role: "assistant",
    phase: "final_answer",
    status: "completed",
    content: [{ type: "output_text", text, annotations: [] }],
  };
  const response = {
    id,
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    model,
    output: [],
    status: "in_progress",
  };
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store",
  });
  let seq = 0;
  function send(type, value) {
    res.write(
      "event: " +
        type +
        "\ndata: " +
        JSON.stringify({ type, sequence_number: seq++, ...value }) +
        "\n\n",
    );
  }
  send("response.created", { response });
  send("response.output_item.added", {
    output_index: 0,
    item: { ...item, status: "in_progress", content: [] },
  });
  send("response.output_text.delta", {
    output_index: 0,
    content_index: 0,
    item_id: item.id,
    delta: text,
  });
  send("response.output_item.done", { output_index: 0, item });
  send("response.completed", {
    response: { ...response, status: "completed", output: [item] },
  });
  res.end();
}
export async function offline(t, edition, count, tasks) {
  const exe = process.env.VAENYX_TEST_CODEX_EXE;
  assert(
    exe && isAbsolute(exe),
    "Provide the absolute path of a trusted Codex executable",
  );
  const grants = new Map(),
    revoked = new Set(),
    pending = [],
    seen = new Set();
  const server = createServer(async (req, res) => {
    const target = grants.get(req.headers.authorization);
    if (req.method !== "POST" || req.url !== "/v1/responses" || !target)
      return res.writeHead(403).end();
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) body += chunk;
    const data = JSON.parse(body);
    const sample = data.input
      .filter((i) => i.role === "user")
      .at(-1)
      ?.content?.at(-1)?.text;
    if (
      !sample ||
      sample !== target.sample ||
      data.model !== target.model ||
      data.tools?.length !== 0 ||
      data.store !== false ||
      !data.stream ||
      seen.has(sample)
    )
      return res.writeHead(400).end();
    seen.add(sample);
    pending.push(() => finish(res, data.model, "ACK " + sample));
    if (pending.length === count) while (pending.length) pending.pop()();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  const f = await fixture(
    t,
    edition,
    tasks,
    async ({ base, workers, exits, dir, authority }) => {
      const { createWorkConnection } = await import(
        base + "packages/suite-host/work-connection.mjs"
      );
      const { transport, planSettings } = await import(
        base + "lite/codex-pipe.mjs"
      );
      const { startLocalPlan } = await import(
        base + "packages/suite-host/plan-login.mjs"
      );
      const records = new Map(),
        logins = new Map();
      const identity = (o) => JSON.stringify([o.company, o.member]);
      return createWorkConnection(
        {
          ...authority,
          version: "1.0.0",
          hostId: "urn:uuid:" + randomUUID(),
          quota: () => [5],
          current: (o, g, binding) =>
            !revoked.has(o.member) &&
            (!binding ||
              records.get(identity(o))?.registration === binding.registration),
          prior: (o) => records.get(identity(o)),
          bind: (o, g, metadata) => {
            records.set(identity(o), { ...o, ...metadata });
            return true;
          },
          async openBrowser(o, url) {
            const login = logins.get(identity(o));
            assert(login.url === url);
            await login.approve();
          },
        },
        {
          async start(options) {
            const owner = options.owner,
              access = randomUUID();
            const target = {
              owner,
              model: tasks ? "fictional-text" : "gpt-5.5",
            };
            grants.set("Bearer " + access, target);
            const login = await rehearsal(startLocalPlan, {
              ...options,
              expected: access,
              model: target.model,
            });
            logins.set(identity(owner), login);
            return login;
          },
          launch(value, owner, generation) {
            const target = grants.get("Bearer " + value);
            assert.deepEqual(target.owner, owner);
            Object.assign(target, { generation });
            workers.push(target);
            const folder = () => mkdtempSync(resolve(dir, "process-"));
            const cwd = folder(),
              home = folder(),
              system = process.env.SystemRoot;
            const flags = planSettings().map((flag) =>
              flag.replace("https://api.openai.com/v1", origin + "/v1"),
            );
            assert(
              flags.some((s) => s.endsWith('base_url="' + origin + '/v1"')),
            );
            const child = spawn(
              exe,
              [
                "app-server",
                "--listen",
                "stdio://",
                ...flags.flatMap((v) => ["-c", v]),
              ],
              {
                cwd,
                windowsHide: true,
                stdio: ["pipe", "pipe", "ignore"],
                env: {
                  SYSTEMROOT: system,
                  WINDIR: system,
                  PATH: resolve(system, "System32"),
                  HOME: home,
                  USERPROFILE: home,
                  CODEX_HOME: folder(),
                  TMP: folder(),
                  TEMP: folder(),
                  APPDATA: folder(),
                  LOCALAPPDATA: folder(),
                  ACCESS_TOKEN: value,
                  NO_PROXY: "127.0.0.1",
                  HTTPS_PROXY: "http://127.0.0.1:1",
                  HTTP_PROXY: "http://127.0.0.1:1",
                },
              },
            );
            target.child = child;
            exits.push(once(child, "close"));
            const pipe = transport(child, cwd);
            return pipe;
          },
        },
      );
    },
  );
  return { f, seen, revoked };
}

if (import.meta.main)
  for (const edition of ["core", "lite"])
    test(
      edition + " | real App Server, synthetic mail, offline model",
      { timeout: 60000 },
      async (t) => {
        const count = 3;
        const { f, seen, revoked } = await offline(t, edition, count);
        const users = Array.from({ length: count }, (_, i) => member(i + 2));
        await Promise.all(
          users.map(async (u) => {
            await f.begin(u);
            assert.equal(
              (await f.request(u, "confirm", undefined, { model: "gpt-5.5" }))
                .state,
              "ready",
            );
            const w = f.workers.find((w) => w.generation === u.generation);
            const sample = "Synthetic mail " + randomUUID();
            w.sample = sample;
            assert.equal(
              (
                await f.request(u, "submit", "reply", {
                  model: "gpt-5.5",
                  input: sample,
                })
              ).state,
              "checking_quota",
            );
            await until(async () => {
              const result = await f.request(u, "read", "reply");
              assert(
                !["interrupted", "revoked"].includes(result.state),
                result.state,
              );
              if (result.state !== "review_required") return false;
              assert.equal(result.answer, "ACK " + sample);
              return true;
            });
          }),
        );
        assert.equal(seen.size, count);
        assert.equal(new Set(f.workers.map((w) => w.child.pid)).size, count);
        revoked.add(users[0].member);
        await f.request(users[0], "submit", "expired", {
          model: "gpt-5.5",
          input: "blocked",
        });
        assert.equal((await f.request(users[0], "status")).error, "denied");
        assert.equal(seen.size, count);
        for (const u of users.slice(1))
          assert.equal(
            (await f.request(u, "disconnect")).state,
            "disconnected",
          );
      },
    );
