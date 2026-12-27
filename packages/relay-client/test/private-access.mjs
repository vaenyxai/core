import assert from "node:assert/strict";
import test from "node:test";
import { computerNumber } from "../computer-number.mjs";
import { checkPrivateAccess, renderPrivateAccess, privateAccessIssue, networkMessage } from "../private-access.mjs";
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

test("offline, denied permission and a verified private refusal take priority over VPN advice", async () => {
  let calls = 0;
  const probe = async () => { calls++; };
  const browser = { onLine: false, permissions: {
    query: async ({ name }) => {
      assert.equal(name, "local-network");
      return { state: "denied" };
    },
  } };
  const failure = problem("unreachable");
  assert.equal(await privateAccessIssue(failure, { browser, probe }), "offline");
  assert.equal(await privateAccessIssue(problem("authority_unavailable"), { browser, probe }), "offline");
  browser.onLine = true;
  assert.equal(await privateAccessIssue(problem("authority_unavailable"), { browser, probe }), "app");
  assert.equal(await privateAccessIssue(failure, { browser, probe }), "permission");
  assert.equal(await privateAccessIssue(problem("RELAY_TAILNET_REQUIRED"), { browser, probe }), "tailnet");
  for (const error of [problem("unauthorized"), problem("unreachable", { unknown: true }), problem("outcome_unknown")]) {
    assert.equal(await privateAccessIssue(error, { browser, probe }), null);
  }
  assert.equal(calls, 0);
  assert.match(networkMessage("permission", cn => cn), /本地网络/);
  for (const issue of ["offline", "permission", "tailnet", "responding", "unverified"]) {
    assert.doesNotMatch(networkMessage(issue, (_, en) => en), /VPN/);
  }
});

test("missing permission support does not impersonate a denial or authorize a connection", async () => {
  const failure = problem("unreachable");
  for (const browser of [{}, { permissions: { query() { throw new TypeError(); } } },
    { permissions: { query: async () => ({ state: "prompt" }) } },
    { permissions: { query: async () => ({ state: "granted" }) } }]) {
    assert.equal(await privateAccessIssue(failure, { browser }), "network");
    assert.equal(await privateAccessIssue(failure, { browser, probe: async () => {} }), "responding");
    for (const [code, expected] of [["RELAY_TAILNET_REQUIRED", "tailnet"], ["private_access_unverified", "unverified"], ["unreachable", "network"]]) {
      assert.equal(await privateAccessIssue(failure, { browser, probe: async () => { throw problem(code); } }), expected);
    }
    await assert.rejects(privateAccessIssue(failure, { browser, probe: async () => { throw problem("identity_changed"); } }), {code: "identity_changed"});
  }
});

test("a diagnostic timeout aborts once, and an unexpected status is not a private refusal", async () => {
  let signal;
  await assert.rejects(checkPrivateAccess(origin, { timeoutMs: 15, fetcher: (_, init) => {
    signal = init.signal;
    return new Promise(() => {});
  }}), {code: "unreachable"});
  assert.equal(signal.aborted, true);
  await assert.rejects(checkPrivateAccess(origin, { fetcher: async () =>
    Response.json({ error: "RELAY_TAILNET_REQUIRED" }, { status: 500 }) }), {code: "private_access_unverified"});
});

function panel(options) {
  const nodes = [];
  const add = (tag, textContent) => {
    const el = { tag, textContent, style: {}, append() {}, replaceChildren() {}, setAttribute(name, value) { this[name] = value; } };
    nodes.push(el);
    return el;
  };
  renderPrivateAccess({
    add,
    button: (text, click) => Object.assign(add("button", text), { click }),
    t: (_, en) => en,
    active: () => true,
    parse: async () => ({ address: origin }),
    ...options,
  });
  return {
    input: nodes.find((el) => el.tag === "input"),
    help: nodes.find((el) => el.tag === "section"),
    issue: () => nodes.find((el) => el["data-vaenyx-issue"]),
    click: (text) => nodes.findLast((el) => el.textContent === text).click(),
  };
}

test("keeps the code on retries and pairs only when reachable", async () => {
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
  await first.click("Connect Vaenyx");
  assert.equal(first.help.hidden, false);
  assert.equal(first.input.value, computerNumber(origin));
  assert.deepEqual(approvals, []);
  reachable = true;
  await first.click("Check Again");
  const second = panel({ ...options, address: origin });
  second.input.value = computerNumber(origin);
  await second.click("Connect Vaenyx");
  assert.equal(second.help.hidden, true);
  assert.deepEqual(approvals, [
    [computerNumber(origin)],
    [computerNumber(origin)],
  ]);
});

test("compare the same computer without pairing, and preserve the code for an explicit retry", async () => {
  let reachable = false;
  const approvals = [], targets = [];
  const ui = panel({
    async check(address) {
      targets.push(address);
      if (!reachable) throw problem("unreachable");
      return address;
    },
    async connect(...args) { approvals.push(args); },
  });
  ui.input.value = computerNumber(origin);
  await ui.click("Connect Vaenyx");
  assert.match(ui.issue().textContent, /Another VPN may interfere/);
  await ui.click("Check After Pausing VPN");
  assert.match(ui.issue().textContent, /unconfirmed/);
  await ui.click("Check Again");
  reachable = true;
  await ui.click("Check After Pausing VPN");
  assert.equal(ui.issue()["data-vaenyx-issue"], "vpn-possible");
  assert.match(ui.issue().textContent, /may conflict/);
  assert.equal(ui.input.value, computerNumber(origin));
  assert.deepEqual(approvals, []);
  assert.deepEqual(targets, Array(4).fill(origin));
  await ui.click("Check Again");
  assert.deepEqual(approvals, [[computerNumber(origin)]]);
});

test("ignore a stale comparison after the user edits the address", async () => {
  let checkCount = 0;
  const ui = panel({
    async check() { checkCount++; throw problem("unreachable"); },
    async connect() { assert.fail("unexpected approval"); },
  });
  ui.input.value = origin;
  await ui.click("Connect Vaenyx");
  ui.input.value = "other";
  ui.input.oninput();
  await ui.click("Check After Pausing VPN");
  assert.equal(checkCount, 1);
  assert.equal(ui.help.hidden, true);
});
