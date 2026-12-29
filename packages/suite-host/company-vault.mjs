import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { linkSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { companyChannel } from "./company-api.mjs";

function fail() { throw Error("company_storage_unavailable"); }

// Only encrypted bytes enter files, including temporary files. Never pass
// secrets as shell arguments, environment variables or diagnostic output.
function dpapi(mode, input) {
  const { platform, env } = globalThis.process;
  if (platform !== "win32" || !env.SystemRoot) fail();
  const exe = resolve(env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
  try {
    return execFileSync(exe, ["-NoProfile", "-NonInteractive", "-File",
      resolve(import.meta.dirname, "company-vault.ps1"), mode], {
      input, windowsHide: true, stdio: ["pipe", "pipe", "ignore"], timeout: 8000,
      maxBuffer: 524288,
    });
  } catch { fail(); }
}

export function sealedStore(file) {
  function info() {
    const entry = lstatSync(file, { throwIfNoEntry: false });
    if (entry && (!entry.isFile() || entry.size > 524288)) fail();
    return entry;
  }
  return {
    read() {
      if (!info()) return null;
      const plain = dpapi("open", readFileSync(file));
      try { return JSON.parse(plain.toString("utf8").replace(/^\uFEFF/, "")); }
      catch { fail(); }
      finally { plain.fill(0); }
    },
    write(record, first = false) {
      const existing = info();
      if (first && existing) fail();
      const plain = Buffer.from(JSON.stringify(record));
      let sealed;
      try { sealed = dpapi("seal", plain); }
      finally { plain.fill(0); }
      if (!sealed?.length) fail();
      const temp = file + "." + randomUUID() + ".tmp";
      writeFileSync(temp, sealed, { flag: "wx", mode: 0o600, flush: true });
      try {
        if (first) linkSync(temp, file);
        else renameSync(temp, file);
      } finally {
        if (lstatSync(temp, { throwIfNoEntry: false })) unlinkSync(temp);
      }
    },
  };
}

export async function initializeBinding(file, binding, transport) {
  const { origin, company, token } = binding;
  const saved = { origin, company, token };
  if (lstatSync(file, { throwIfNoEntry: false }) ||
    lstatSync(file + ".connections", { throwIfNoEntry: false })) fail();
  const reply = await companyChannel(saved, transport)("inspect");
  // Do not substitute a fresh host for an already registered installation.
  if (reply?.ok !== true || reply.versions !== undefined) fail();
  sealedStore(file).write(saved, true);
}
