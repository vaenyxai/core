import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { componentsRoot } from "./component-install.js";
import { downloadFile } from "./voice-local.js";

const exec = promisify(execFile);
const system = process.env.SystemRoot ?? "C:\\Windows";
type Artifact = readonly [name: string, url: string, sha256: string];

export function localImageComponent(
  folder: string,
  runner: string,
  files: readonly Artifact[],
) {
  let directory = "";
  let installing = false;
  let failed = false;

  function configure(dataDirectory: string) {
    directory = resolve(componentsRoot(dataDirectory), folder);
  }

  function status() {
    if (process.platform !== "win32" || !directory) return "unavailable";
    if (installing) return "installing";
    if (
      [runner, ...files.slice(1).map((file) => file[0])].every((file) =>
        existsSync(resolve(directory, file)),
      )
    )
      return "ready";
    return failed ? "failed" : "missing";
  }

  async function install() {
    const parent = resolve(directory, "..");
    await mkdir(parent, { recursive: true });
    const staging = await mkdtemp(resolve(parent, "image-install-"));
    try {
      for (const [name, url, sha] of files) {
        const path = resolve(staging, name);
        await downloadFile(url, path, () => {}, AbortSignal.timeout(900_000));
        const hash = createHash("sha256");
        for await (const chunk of createReadStream(path)) hash.update(chunk);
        if (hash.digest("hex") !== sha)
          throw new Error("MODEL_CHECKSUM_MISMATCH");
      }
      await exec(
        resolve(system, "System32/tar.exe"),
        ["-xf", "runner.zip", "-C", staging],
        { cwd: staging, windowsHide: true, timeout: 60000 },
      );
      await rm(resolve(staging, "runner.zip"));
      if (!existsSync(resolve(staging, runner)))
        throw new Error("MODEL_RUNNER_MISSING");
      await rename(staging, directory);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }

  function start() {
    if (!["missing", "failed"].includes(status())) return;
    installing = true;
    failed = false;
    void install()
      .catch(() => {
        failed = true;
      })
      .finally(() => {
        installing = false;
      });
  }

  return { configure, status, start, path: () => directory };
}
