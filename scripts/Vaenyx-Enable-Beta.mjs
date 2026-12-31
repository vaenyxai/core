// Offline step for an explicitly opted-in installation. No server endpoint.
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { databasePath, instanceLockPath } from "./lib/paths.mjs";
import { acquireInstanceLock } from "./lib/instance-lock.mjs";
import process from "node:process";

if (process.argv[2] !== "--confirm-beta" || !existsSync(databasePath))
  throw Error("An existing stopped installation and explicit Beta opt-in are required.");
const lock = acquireInstanceLock(instanceLockPath, "beta-enrolment");
if (lock.delegated) throw Error("Exclusive access required.");
try {
  const db = new DatabaseSync(databasePath);
  try {
    db.exec("BEGIN IMMEDIATE");
    db.exec("INSERT INTO instance_settings(key,value,updated_at) VALUES ('update.channel','beta',CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP");
    if (db.prepare("SELECT value FROM instance_settings WHERE key='update.channel'").get()?.value !== "beta")
      throw Error("Beta setting not confirmed.");
    db.exec("COMMIT");
    process.stdout.write("Beta channel saved and verified.\n");
  } finally { db.close(); }
} finally { lock.release(); }
