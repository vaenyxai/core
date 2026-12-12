import assert from "node:assert/strict";
import test from "node:test";
import { createActionClient } from "../actions.mjs";
import { createRelayClient } from "../client.mjs";

const actions = [{ id: "item.set", kind: "write", label: "Set item" }];
const revision = globalThis.crypto.randomUUID();
const row = {
  id: globalThis.crypto.randomUUID(),
  actionId: "item.set",
  kind: "write",
  input: "Set count to 5",
  expiresAt: 1000,
};
const registration = { revision, expiresAt: 2000 };
function fixture(replies) {
  const calls = [];
  const relay = createRelayClient({
    connection: {
      read: async (options) => {
        assert.deepEqual(options, { operation: "actions", write: true });
        return {
          data: {
            connection: {
              token: "test-only-app-token",
              relay_origin: "https://box.example",
            },
          },
        };
      },
    },
    fetcher: async (url, options) => {
      assert.equal(options.method, "POST");
      assert.equal(options.headers.authorization, "Bearer test-only-app-token");
      assert.equal(options.credentials, "omit");
      calls.push({ url, body: JSON.parse(options.body) });
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      return new globalThis.Response(JSON.stringify(reply));
    },
  });
  return { client: createActionClient(relay, () => 100), calls };
}
test("uses the existing authenticated Relay without a callback, automatic polling or retries", async () => {
  const { client, calls } = fixture([
    registration,
    { request: null },
    { request: row },
    { accepted: true },
    { accepted: true },
  ]);
  await assert.rejects(client.claim(), {
    code: "action_registration_required",
  });
  assert.deepEqual(await client.register(actions), registration);
  assert.equal(await client.claim(), null);
  assert.deepEqual(await client.claim(), row);
  assert.deepEqual(await client.complete(row.id, true, "Done"), {
    accepted: true,
  });
  await client.complete(row.id, true, "Done");
  await assert.rejects(client.complete(row.id, true, "Changed"), {
    code: "action_conflict",
  });
  assert.deepEqual(
    calls.map((c) => c.url),
    ["register", "claim", "claim", "complete", "complete"].map(
      (name) => "https://box.example/v1/relay/actions/" + name,
    ),
  );
  assert.deepEqual(
    calls.map((c) => c.body),
    [
      { actions },
      { revision },
      { revision },
      ...Array(2).fill({ id: row.id, revision, ok: true, result: "Done" }),
    ],
  );
});
test("rejects mismatched, stale, replayed and undeclared operations", async () => {
  const invalid = [
    { ...row, kind: "read" },
    { ...row, actionId: "other" },
    { ...row, expiresAt: 90 },
    { ...row, expiresAt: 3000 },
    { ...row, input: "https://example.test" },
  ];
  const { client } = fixture([
    registration,
    ...invalid.map((request) => ({ request })),
    { request: row },
    registration,
    { request: row },
  ]);
  await client.register(actions);
  for (const unused of invalid) {
    assert.ok(unused);
    await assert.rejects(client.claim(), {
      code: "invalid_response",
      unknown: true,
    });
  }
  await client.claim();
  await client.register(actions);
  await assert.rejects(client.claim(), { code: "invalid_response" });
});
test("validates before sending and never repeats a claim after network loss", async () => {
  const { client, calls } = fixture([
    registration,
    new Error("network failure"),
  ]);
  await assert.rejects(
    client.register([{ ...actions[0], url: "https://example.test" }]),
    { code: "invalid_request" },
  );
  await client.register(actions);
  await assert.rejects(client.claim(), { unknown: true });
  await assert.rejects(client.complete(row.id, true, "Unseen"), {
    code: "invalid_request",
  });
  assert.equal(calls.length, 2);
});
test("refuses outbound credentials, oversized results or a parallel claim", async () => {
  const { client, calls } = fixture([registration, { request: row }]);
  await client.register(actions);
  const pending = client.claim();
  await assert.rejects(client.claim(), { code: "action_busy" });
  await pending;
  for (const value of [
    "password=test",
    "vaenyx_app_fixture",
    "字".repeat(4001),
    "https://example.test",
  ]) {
    await assert.rejects(client.complete(row.id, true, value), {
      code: "invalid_request",
    });
  }
  assert.equal(calls.length, 2);
});
