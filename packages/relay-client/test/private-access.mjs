import assert from "node:assert/strict";
import test from "node:test";
import { computerNumber } from "../computer-number.mjs";
import { checkPrivateAccess, renderPrivateAccess } from "../private-access.mjs";
import { problem } from "../protocol.mjs";

const origin = "https://my-computer.example.ts.net";
const { Response } = globalThis;

test("checks the number locally and sends no grant, cookies, or referrer", async () => {
  const result = await checkPrivateAccess(computerNumber(origin), {
    async fetcher(url, init) {
      assert.equal(url, origin + "/v1/relay/profile");
      assert.equal(init.method, "GET");
      assert.equal(init.credentials, "omit");
      assert.equal(init.referrerPolicy, "no-referrer");
      assert.equal(init.redirect, "error");
      assert.equal(init.headers, undefined);
      assert.equal(init.body, undefined);
      return Response.json(
        { error: "RELAY_PROFILE_REQUIRED" },
        { status: 401 },
      );
    },
  });
  assert.equal(result, origin);
});

test("distinguishes outside-Tailnet, unreachable, and unrecognized responses", async () => {
  for (const [fetcher, code] of [
    [
      async () =>
        Response.json({ error: "RELAY_TAILNET_REQUIRED" }, { status: 403 }),
      "RELAY_TAILNET_REQUIRED",
    ],
    [
      async () => {
        throw new TypeError("Network error");
      },
      "unreachable",
    ],
    [
      async () => Response.json({ error: "unauthorized" }, { status: 401 }),
      "private_access_unverified",
    ],
    [async () => Response.json({ ok: true }), "private_access_unverified"],
  ]) {
    await assert.rejects(checkPrivateAccess(origin, { fetcher }), { code });
  }
  await assert.rejects(
    checkPrivateAccess("https://example.com", {
      fetcher() {
        assert.fail("An untrusted address must never be fetched");
      },
    }),
    { code: "private_address_required" },
  );
});

function panel(options) {
  const nodes = [];
  const add = (tag, textContent) => {
    const el = { tag, textContent, style: {}, append() {}, setAttribute() {} };
    nodes.push(el);
    return el;
  };
  renderPrivateAccess({
    add,
    button: (text, click) => Object.assign(add("button", text), { click }),
    t: (_, en) => en,
    active: () => true,
    ...options,
  });
  return {
    input: nodes.find((el) => el.tag === "input"),
    help: nodes.find((el) => el.tag === "section"),
    click: (text) => nodes.find((el) => el.textContent === text).click(),
  };
}

test("keeps the computer number on retries and starts approval only when reachable", async () => {
  const approvals = [];
  let reachable = false;
  const options = {
    async check(address) {
      if (!reachable) throw problem("unreachable");
      return address;
    },
    async connect(...args) {
      approvals.push(args);
    },
  };
  const first = panel(options);
  first.input.value = computerNumber(origin);
  await first.click("Continue");
  assert.equal(first.help.hidden, false);
  assert.equal(first.input.value, computerNumber(origin));
  assert.deepEqual(approvals, []);
  reachable = true;
  await first.click("I’m Signed In, Continue");
  const second = panel({ ...options, address: origin });
  await second.click("Continue");
  assert.equal(second.help.hidden, true);
  assert.deepEqual(approvals, [
    [origin, false],
    [origin, false],
  ]);
});
