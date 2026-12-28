import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createPlanHost } from "../../packages/suite-host/plan-host.mjs";
import { startLocalPlan } from "../../packages/suite-host/plan-login.mjs";
import { rehearsal } from "./issuer.mjs";
import { planSettings } from "../../lite/codex-pipe.mjs";

test("only one active member may hold a verified subject; cancelling a pending login prevents launch", async (t) => {
  const people = new Map(),
    grants = new Map(),
    hostId = "urn:uuid:" + randomUUID();
  let launches = 0,
    holds = 0,
    cancel = false;
  const host = createPlanHost(
    {
      consume(ticket) {
        const g = grants.get(ticket);
        grants.delete(ticket);
        return g;
      },
      allowed: () => true,
      hostId,
      prior: () => null,
      version: "1.0.0",
      current: () => true,
      quota: () => [1],
      bind: (member, generation, meta) => {
        assert.deepEqual(Object.keys(meta).sort(), [
          "hostId",
          "registration",
          "subject",
        ]);
        holds++;
        return true;
      },
      async openBrowser(owner, url) {
        const pending = people.get(owner.member);
        assert(pending.url === url);
        if (cancel) pending.cancel();
        else await pending.approve();
      },
    },
    {
      async start(options) {
        const login = await rehearsal(startLocalPlan, {
          ...options,
          subject: "same",
        });
        people.set(options.owner.member, login);
        return login;
      },
      launch() {
        launches++;
        const c = {
          features: { code_mode: { enabled: false } },
          permissions: {
            "vaenyx-isolated": {
              network: { enabled: false },
              filesystem: { ":workspace_roots": "read" },
            },
          },
        };
        for (const flag of planSettings()) {
          const [name, value] = flag.split("=");
          if (name.startsWith("features.") && !name.includes("code_mode"))
            c.features[name.slice(9)] = false;
          if (!name.includes(".") && name !== "mcp_servers")
            c[name] = JSON.parse(value);
        }
        return {
          close() {},
          notify() {},
          async call(m) {
            if (m === "config/read") return { config: c };
            if (m === "mcpServerStatus/list") return { data: [] };
            if (m === "initialize") return {};
            throw Error("unexpected operation");
          },
        };
      },
    },
  );
  t.after(() => host.close());
  async function action(member, op, generation) {
    const ticket = randomUUID();
    grants.set(ticket, {
      op,
      member,
      company: "c",
      engine: "openai-app-server",
      session: member,
      app: "mail",
      generation,
      sessionExpires: Date.now() + 10000,
      model: "fictional-text",
      consent: true,
    });
    return host.dispatch(ticket, { op, generation });
  }
  async function login(member) {
    const { generation } = await action(member, "begin");
    return action(member, "confirm", generation);
  }
  const a = await login("a");
  assert.equal(a.state, "ready");
  assert.equal((await login("b")).error, "login_failed");
  assert.equal(launches, 1);
  assert.equal(holds, 1);
  await action("a", "disconnect", a.generation);
  cancel = true;
  assert.equal((await login("b")).error, "login_failed");
  assert.equal(launches, 1);
  cancel = false;
  assert.equal((await login("b")).state, "ready");
  assert.equal(launches, 2);
});

test("work tickets expire, keep the verified operation, and cannot select a personal account", async (t) => {
  const { workTickets } =
    await import("../../packages/suite-host/work-connection.mjs");
  let clock = 1;
  const tickets = workTickets({
    now: () => clock,
    allowed: (g) => g.member === "sam",
  });
  t.after(tickets.close);
  const grant = {
    engine: "openai-app-server",
    member: "sam",
    sessionExpires: 200000,
    model: "original",
  };
  assert.equal(tickets.issue({ ...grant, engine: "openai-cli" }), null);
  assert.equal(tickets.issue({ ...grant, member: "wrong" }), null);
  const key = tickets.issue(grant);
  grant.model = "replacement";
  assert.equal(tickets.consume(key).model, "original");
  assert.equal(tickets.consume(key), null);
  const a = tickets.issue(grant),
    b = tickets.issue({ ...grant, sessionExpires: 100 });
  clock = 100;
  assert.equal(tickets.consume(b), null);
  clock = 60001;
  assert.equal(tickets.consume(a), null);
  const c = tickets.issue(grant);
  tickets.close();
  assert.equal(tickets.consume(c), null);
  assert.equal(tickets.issue(grant), null);
});
