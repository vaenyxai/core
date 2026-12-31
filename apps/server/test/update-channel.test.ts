import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  checkForUpdate,
  stageUpdate,
  compareVersions,
  changeChannel,
} from "../src/modules/core/updates.js";
import { pickRelease, releaseApi } from "../src/modules/core/update-channel.js";
import type { DatabaseHandle } from "../src/db/database.js";

const stable = "v1.2.3.0";
const beta = "beta-1.2.3.12";
function row(tag_name: string, prerelease = tag_name.startsWith("beta-")) {
  return {
    tag_name,
    prerelease,
    draft: false,
    assets: ["vaenyx-setup.zip", "vaenyx-setup.zip.sha256"].map((name) => ({
      name,
      state: "uploaded",
      size: 10,
      browser_download_url:
        "https://github.com/vaenyxai/core/releases/download/" +
        tag_name +
        "/" +
        name,
    })),
  };
}
const select = (rows: unknown) =>
  pickRelease(rows, "beta", compareVersions).version;
it("Stable excludes previews and Beta also receives newer stable releases", () => {
  expect(releaseApi("stable")).toMatch(/releases\/latest$/);
  expect(releaseApi("beta")).toMatch(/releases\?per_page=100$/);
  expect(pickRelease(row(stable), "stable", compareVersions).version).toBe(
    "1.2.3.0",
  );
  expect(() => pickRelease(row(beta), "stable", compareVersions)).toThrow();
  expect(select([row("beta-1.2.3.9"), row(beta), row(stable)])).toBe(
    "1.2.3.12",
  );
  expect(select([row(beta), row("v1.2.4.0")])).toBe("1.2.4.0");
  const hostile = row(beta);
  hostile.assets[0]!.browser_download_url = "https://example.invalid/download";
  expect(
    select([
      hostile,
      row(stable),
      row(beta, false),
      row("v2.0.0.0", true),
      row("beta-2.0.0.0"),
      row("beta-2.1.1.1-dev"),
      { ...row(beta), draft: true },
      { ...row(beta), assets: row(beta).assets.slice(0, 1) },
    ]),
  ).toBe("1.2.3.0");
});
const dirs: string[] = [];
function fixture() {
  const root = mkdtempSync(resolve(tmpdir(), "vx-channel-"));
  dirs.push(root);
  let value = "beta";
  const db = {
    sqlite: {
      prepare: () => ({
        get: () => ({ value }),
        run: (next: string) => {
          value = next;
        },
      }),
    },
  } as unknown as DatabaseHandle;
  return {
    repositoryRoot: root,
    dataDirectory: resolve(root, "db"),
    db,
    version: "1.2.3.0",
  };
}
afterEach(() => {
  vi.unstubAllGlobals();
  for (const path of dirs.splice(0))
    rmSync(path, { recursive: true, force: true });
});

it("locks in-flight checks, caches unattended checks and clears stale offers on switch without downgrading", async () => {
  const c = fixture();
  const fake = vi.fn(async () => Response.json([row(beta)]));
  vi.stubGlobal("fetch", fake);
  const check = () =>
    checkForUpdate("1.2.3.9", c.repositoryRoot, c.dataDirectory, c.db, true);
  const first = check();
  expect(changeChannel(c.repositoryRoot, c.db, "stable", "beta")).toBe(false);
  expect((await first).updateAvailable).toBe(true);
  await check();
  expect(fake).toHaveBeenCalledTimes(1);
  expect(changeChannel(c.repositoryRoot, c.db, "stable", "beta")).toBe(true);
  fake.mockImplementation(async () => Response.json(row(stable)));
  expect(await check()).toMatchObject({
    channel: "stable",
    updateAvailable: false,
    availableVersion: "1.2.3.0",
  });
  expect(fake).toHaveBeenCalledTimes(2);
});

it("keeps Git checkouts protected even with Beta selected", async () => {
  const c = fixture();
  mkdirSync(resolve(c.repositoryRoot, ".git"));
  const fake = vi.fn(async () => Response.json([row(beta)]));
  vi.stubGlobal("fetch", fake);
  await checkForUpdate(c.version, c.repositoryRoot, c.dataDirectory, c.db);
  expect(
    (await stageUpdate({ ...c, channel: "beta", expectedVersion: "1.2.3.12" }))
      .phase,
  ).toBe("error");
  expect(fake).toHaveBeenCalledTimes(1);
});

it.each(["valid", "wrongBuild", "badHash", "changed"])(
  "stages only the confirmed and verified Beta package (%s)",
  async (scenario) => {
    const c = fixture(),
      root = c.repositoryRoot;
    const expectedVersion = "1.2.3.12";
    const dir = resolve(root, "Vaenyx");
    for (const path of ["apps/server/src", "apps/server/migrations"])
      mkdirSync(resolve(dir, path), { recursive: true });
    for (const name of [
      "package.json",
      "package-lock.json",
      "Vaenyx-Service-Run.cmd",
    ])
      writeFileSync(resolve(dir, name), "");
    writeFileSync(
      resolve(dir, "apps/server/src/config.ts"),
      'version: "' +
        (scenario === "wrongBuild" ? "1.2.3.99" : expectedVersion) +
        '"',
    );
    execFileSync("tar", ["-cf", "candidate.tar", "Vaenyx"], { cwd: root });
    const bytes = readFileSync(resolve(root, "candidate.tar"));
    const hash = createHash("sha256").update(bytes).digest("hex");
    let checks = 0;
    const fake = vi.fn(async (url: string) => {
      if (url.endsWith(".sha256"))
        return new Response(scenario === "badHash" ? "bad" : hash);
      if (url.endsWith(".zip")) return new Response(new Uint8Array(bytes));
      checks++;
      return Response.json([
        row(scenario === "changed" && checks === 2 ? "beta-1.2.3.13" : beta),
      ]);
    });
    vi.stubGlobal("fetch", fake);
    await checkForUpdate(c.version, root, c.dataDirectory, c.db);
    const staged = await stageUpdate({
      ...c,
      channel: "beta",
      expectedVersion,
    });
    const file = resolve(root, "config/update-pending.json");
    expect(existsSync(file)).toBe(scenario === "valid");
    if (scenario === "valid") {
      expect(staged.phase).toBe("staged");
      expect(JSON.parse(readFileSync(file, "utf8")).version).toBe(
        expectedVersion,
      );
      expect(changeChannel(root, c.db, "stable", "beta")).toBe(false);
    } else if (scenario === "changed") {
      expect(fake).toHaveBeenCalledTimes(2);
      expect(staged.updateAvailable).toBe(false);
    } else expect(staged.phase).toBe("error");
  },
);
