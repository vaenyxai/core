import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { initializeBinding, sealedStore } from "../../packages/suite-host/company-vault.mjs";

const proc = globalThis.process;
const win = { skip: proc.platform !== "win32", timeout: 40000 };
const sample = () => ({ origin: "https://suite.example.test", company: "fiction",
  token: randomBytes(32).toString("base64url") });
function example(t) {
  const dir = mkdtempSync(join(tmpdir(), "company control "));
  const file = join(dir, "binding");
  t.after(() => {
    for (const name of [file, file + ".connections"]) if (existsSync(name)) unlinkSync(name);
    rmdirSync(dir);
  });
  return file;
}

test("initialize inspects only the named company and never replaces an existing registration", async t => {
  const file = example(t), binding = sample();
  const inspect = reply => async (url, init) => {
    assert.equal(url, binding.origin + "/api/integration/company-ai");
    assert.deepEqual(JSON.parse(init.body), { action: "inspect", company: binding.company });
    assert.equal(init.redirect, "error");
    return Response.json(reply);
  };
  await assert.rejects(initializeBinding(file, binding, inspect({ ok: false })));
  await assert.rejects(initializeBinding(file, binding, inspect({ ok: true, versions: {} })));
  assert.equal(existsSync(file), false);
  writeFileSync(file + ".connections", "existing");
  await assert.rejects(initializeBinding(file, binding, inspect({ ok: true })));
  assert.equal(existsSync(file), false);
});

test("Windows binding and sidecar are independently protected and survive restart", win, async t => {
  const file = example(t), binding = sample();
  await initializeBinding(file, binding, async () => Response.json({ ok: true }));
  const contents = readFileSync(file);
  assert(!contents.includes(binding.token));
  assert.deepEqual(sealedStore(file).read(), binding);
  await assert.rejects(initializeBinding(file, sample(), async () => Response.json({ ok: true })));
  assert.throws(() => sealedStore(file).write(sample(), true));
  const other = file + ".connections", value = sample();
  sealedStore(other).write(value);
  assert(!readFileSync(other).includes(value.token));
  sealedStore(other).write({ current: {} });
  assert.deepEqual(sealedStore(other).read(), { current: {} });
  const broken = readFileSync(other).subarray(0, 18);
  writeFileSync(other, broken);
  assert.throws(() => sealedStore(other).read(), /company_storage_unavailable/);
  assert.deepEqual(readFileSync(file), contents);
});

test("previous CurrentUser JSON with BOM loads, launcher refuses duplicate setup before any prompt", win, t => {
  const file = example(t), binding = sample();
  const exe = resolve(proc.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
  const args = ["-NoProfile", "-NonInteractive", "-File"];
  writeFileSync(file, execFileSync(exe, [...args, "packages/suite-host/company-vault.ps1", "seal"], {
    input: "\uFEFF" + JSON.stringify(binding), windowsHide: true, timeout: 10000,
  }));
  assert.deepEqual(sealedStore(file).read(), binding);
  const result = spawnSync(exe, [...args, "packages/suite-host/company-local.ps1",
    "-Binding", file, "-Node", proc.execPath, "-Initialize"], { encoding: "utf8", windowsHide: true, timeout: 10000 });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /already exists/);
  assert(!(result.stdout + result.stderr).includes(binding.token));
});
