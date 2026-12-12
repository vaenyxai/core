import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DatabaseHandle } from "../src/db/database.js";
import { createAppActions } from "../src/modules/core/app-actions.js";

const connections: DatabaseSync[] = [];
const services: ReturnType<typeof createAppActions>[] = [];
afterEach(() => {
  for (const service of services.splice(0)) service.close();
  vi.useRealTimers();
  for (const sqlite of connections.splice(0)) sqlite.close();
});
const actions = [
  { id: "report.read", label: "Read report", kind: "read" },
  { id: "item.set", label: "Set item", kind: "write" },
];
function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  connections.push(sqlite);
  sqlite.exec(`CREATE TABLE app_profiles (id TEXT PRIMARY KEY, name TEXT, kind TEXT, enabled INTEGER, token_hash TEXT);
    INSERT INTO app_profiles VALUES ('one','First','relay',1,'hash-one'),('two','Second','relay',1,'hash-two'),('method','Method','method',1,'hash-method');`);
  let time = 1000;
  const service = createAppActions({ sqlite } as DatabaseHandle, () => time);
  services.push(service);
  const { revision } = service.register("one", { actions });
  const approval = {
    profileId: "one",
    revision,
    actionId: "item.set",
    kind: "write",
    input: "Set count to 5",
    requestId: randomUUID(),
    approved: true,
  };
  return {
    service,
    sqlite,
    approval,
    revision,
    advance(ms: number) {
      time += ms;
    },
  };
}

describe("App actions", () => {
  it("releases idle leases and cancels only this instance's timers at shutdown", () => {
    vi.useFakeTimers();
    const first = fixture();
    const second = fixture();
    first.service.approve(first.approval);
    second.service.approve(second.approval);
    expect(vi.getTimerCount()).toBe(2);
    first.service.close();
    expect(first.service.list()).toEqual({ apps: [], requests: [] });
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(600000);
    expect(vi.getTimerCount()).toBe(0);
    // The injected service clock never advanced, so this can only be
    // empty because the idle timer ran without a request.
    expect(second.service.list()).toEqual({ apps: [], requests: [] });
  });
  it("requires explicit approval and exact action kind, isolates profiles and delivers once", () => {
    const { service, approval, revision } = fixture();
    const second = service.register("two", { actions });
    expect(service.register("one", { actions }).revision).toBe(revision);
    expect(service.claim("one", { revision })).toEqual({ request: null });
    expect(() => service.approve({ ...approval, approved: false })).toThrow(
      "ACTION_INVALID",
    );
    expect(() => service.approve({ ...approval, kind: "read" })).toThrow(
      "ACTION_CONFLICT",
    );
    const { id } = service.approve(approval);
    const receipt = { id, revision, ok: true, result: "Updated" };
    expect(() => service.complete("one", receipt)).toThrow("ACTION_CONFLICT");
    expect(service.claim("two", { revision: second.revision })).toEqual({
      request: null,
    });
    expect(() => service.claim("two", { revision })).toThrow("ACTION_CONFLICT");
    expect(service.claim("one", { revision })).toEqual({
      request: {
        id,
        actionId: "item.set",
        kind: "write",
        input: approval.input,
        expiresAt: 121000,
      },
    });
    expect(() =>
      service.complete("two", { ...receipt, revision: second.revision }),
    ).toThrow("ACTION_NOT_FOUND");
    expect(() => service.cancel({ id })).toThrow("ACTION_CONFLICT");
    expect(service.approve(approval).status).toBe("claimed");
    expect(service.claim("one", { revision })).toEqual({ request: null });
    expect(service.complete("one", receipt)).toEqual({ accepted: true });
    expect(service.complete("one", receipt)).toEqual({ accepted: true });
    expect(() => service.complete("one", { ...receipt, ok: false })).toThrow(
      "ACTION_CONFLICT",
    );
    expect(() => service.approve({ ...approval, input: "Changed" })).toThrow(
      "ACTION_CONFLICT",
    );
    expect(service.approve(approval).status).toBe("completed");
    expect(service.list().requests).toMatchObject([
      { id, result: "Updated", status: "completed" },
    ]);
    expect(JSON.stringify(service.list())).not.toContain("hash-one");
  });
  it("keeps cancellation, failure, unclaimed expiry and ambiguous delivery distinct", () => {
    const { service, approval, revision, advance } = fixture();
    const next = () =>
      service.approve({
        ...approval,
        requestId: randomUUID(),
        kind: "read",
        actionId: "report.read",
      });
    const cancelled = next().id;
    expect(service.cancel({ id: cancelled }).status).toBe("cancelled");
    const failed = next().id;
    expect(service.claim("one", { revision }).request?.id).toBe(failed);
    service.complete("one", {
      id: failed,
      revision,
      ok: false,
      result: "No report",
    });
    const lost = next().id;
    expect(service.claim("one", { revision }).request?.id).toBe(lost);
    next();
    advance(120000);
    expect(service.claim("one", { revision })).toEqual({ request: null });
    expect(() =>
      service.complete("one", { id: lost, revision, ok: true, result: "late" }),
    ).toThrow("ACTION_CONFLICT");
    expect(service.list().requests.map((row) => row.status)).toEqual([
      "expired",
      "unknown",
      "failed",
      "cancelled",
    ]);
    advance(480000);
    expect(service.list()).toEqual({ apps: [], requests: [] });
    expect(service.register("one", { actions }).revision).not.toBe(revision);
  });
  it.each([
    "UPDATE app_profiles SET enabled=0",
    "UPDATE app_profiles SET token_hash='replacement'",
    "DELETE FROM app_profiles",
    "UPDATE app_profiles SET kind='method'",
  ])("revokes immediately after %s", (sql) => {
    const { service, approval, revision, sqlite } = fixture();
    service.approve(approval);
    sqlite.exec(sql);
    expect(() => service.claim("one", { revision })).toThrow(
      "ACTION_FORBIDDEN",
    );
    expect(service.list()).toEqual({ apps: [], requests: [] });
  });
  it("invalidates stale UI approvals after edits, disconnects, or explicit revocation", () => {
    const { service, approval, revision } = fixture();
    expect(() => service.register("method", { actions })).toThrow(
      "ACTION_FORBIDDEN",
    );
    service.approve(approval);
    const update = service.register("one", {
      actions: [{ ...actions[1], label: "Updated label" }],
    });
    expect(update.revision).not.toBe(revision);
    expect(() => service.approve(approval)).toThrow("ACTION_CONFLICT");
    expect(service.list().requests).toEqual([]);
    service.register("one", { actions: [] });
    expect(service.list().apps).toEqual([]);
    service.register("one", { actions });
    service.invalidate("one");
    expect(service.list().apps).toEqual([]);
  });
  it("refuses callbacks, hidden payloads, secrets and oversized fields", () => {
    const { service, approval, revision } = fixture();
    for (const input of [
      "https://example.test",
      "//example.test",
      "javascript:run()",
      "<img>",
      "test\u202e",
      "token=fixture",
      "Bearer fixture",
      "vaenyx_app_fake",
      "字".repeat(501),
    ]) {
      expect(() => service.approve({ ...approval, input })).toThrow(
        "ACTION_INVALID",
      );
    }
    expect(() => service.approve({ ...approval, memory: "extra" })).toThrow(
      "ACTION_INVALID",
    );
    for (const list of [
      [actions[0], actions[0]],
      [{ ...actions[0], url: "https://example.test" }],
      [{ ...actions[0], kind: "exec" }],
      [{ ...actions[0], label: "First\nsecond" }],
      Array(9).fill(actions[0]),
    ]) {
      expect(() => service.register("one", { actions: list })).toThrow(
        "ACTION_INVALID",
      );
    }
    const { id } = service.approve(approval);
    service.claim("one", { revision });
    for (const result of [
      "字".repeat(4001),
      "file:///local",
      "cookie=fixture",
    ]) {
      expect(() =>
        service.complete("one", { revision, id, ok: true, result }),
      ).toThrow("ACTION_INVALID");
    }
  });
  it("bounds queue size without evicting a consumed request ID", () => {
    const { service, approval } = fixture();
    for (let i = 0; i < 32; i++)
      service.approve({ ...approval, requestId: randomUUID() });
    expect(() => service.approve(approval)).toThrow("ACTION_LIMIT");
  });
});
