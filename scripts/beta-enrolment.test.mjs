import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { acquireInstanceLock } from "./lib/instance-lock.mjs";

test("Beta opt-in requires explicit consent and an idle instance, preserves settings", () => {
  const dir = mkdtempSync(resolve(tmpdir(), "vx-beta-"));
  const path = resolve(dir, "instance.lock.json");
  const db = new DatabaseSync(resolve(dir, "vaenyx.db"));
  try {
    db.exec("CREATE TABLE instance_settings(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT); INSERT INTO instance_settings VALUES ('keep','yes',NULL)");
    const run = (...args) => spawnSync(process.execPath, [resolve(import.meta.dirname, "Vaenyx-Enable-Beta.mjs"), ...args], {
      env: { ...process.env, VAENYX_DATA_DIR: dir, VAENYX_INSTANCE_LOCK_PATH: path, VAENYX_INSTANCE_LOCK_TOKEN: "" },
    }).status;
    assert.equal(run(),1);
    const lock = acquireInstanceLock(path, "test");
    try { assert.equal(run("--confirm-beta"),1); } finally { lock.release(); }
    assert.equal(db.prepare("SELECT COUNT(*) n FROM instance_settings").get().n,1);
    assert.equal(run("--confirm-beta"),0);
    assert.equal(run("--confirm-beta"),0);
    assert.deepEqual(db.prepare("SELECT value FROM instance_settings ORDER BY key").all().map(r => r.value),["yes","beta"]);
  } finally { db.close(); rmSync(dir,{recursive:true,force:true}); }
});
