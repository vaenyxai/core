// Update Now (onboarding spec section 5 v2). A user who installed from the
// zip has no git, so the old pull-based updater cannot help them.
//
// The safety model matters more than the feature:
//   * while Vaenyx runs, we only LOOK and DOWNLOAD - nothing on disk that the
//     running server needs is touched;
//   * the download is verified against the SHA-256 published beside it, and
//     sanity-checked for the files an install cannot boot without;
//   * the actual swap happens after the server has exited, from the watchdog,
//     with a rollback snapshot taken first (scripts/Vaenyx-Apply-Update.ps1).
// So a failed or interrupted update can never leave a half-written install
// behind the user's back.
import { createHash } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { rename } from "node:fs/promises";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import type { UpdateStatus } from "@vaenyx/contracts";
import { ownerSafeErrorText } from "../../runtime/owner-safe-errors.js";
import { pushLanguage } from "./push.js";

import {
  readChannel,
  pickRelease,
  releaseApi,
  type Channel,
} from "./update-channel.js";
import type { DatabaseHandle } from "../../db/database.js";

// H-006 network budget (Oskar, 2026-09-19): checking for or downloading an
// update must never sit silent for minutes on a stalled network. Node's own
// defaults only give up after roughly five minutes per phase.
//   - The release check has a short deadline for the whole request.
//   - The download has a NO-PROGRESS deadline rather than a whole-file wall
//     clock: every chunk resets it, so a slow connection that keeps moving
//     still finishes, and only a stall fails.
// Both overridable for tests; the defaults are the product's.
function budgetMs(name: string, fallback: number): number {
  const raw = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isInteger(raw) && raw > 0 ? raw : fallback;
}
const UPDATE_CHECK_TIMEOUT_MS = 15_000;
const UPDATE_DOWNLOAD_STALL_MS = 30_000;

/** A network failure on the update path, as one stable internal code. */
function isNetworkFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "AbortError" ||
    error.name === "TimeoutError" ||
    error.message === "fetch failed" ||
    error.message.startsWith("UPDATE_NETWORK") ||
    /ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR/i.test(
      `${error.message} ${String((error as { cause?: { code?: string } }).cause?.code ?? "")}`,
    )
  );
}
const ASSET_NAME = "vaenyx-setup.zip";
const HASH_ASSET_NAME = "vaenyx-setup.zip.sha256";

// Files a package must contain before we are willing to swap it in.
const REQUIRED_ENTRIES = [
  "package.json",
  "package-lock.json",
  "apps/server/migrations",
  "Vaenyx-Service-Run.cmd",
];

interface UpdateState {
  channel: Channel;
  checkedAt: number;
  phase: UpdateStatus["phase"];
  detail: string | null;
  availableVersion: string | null;
  notes: string | null;
}

const instances = new Map<string, UpdateState>();
function stateFor(root: string, db?: DatabaseHandle): UpdateState {
  const channel = readChannel(db);
  const current = instances.get(root);
  if (current && current.channel === channel) return current;
  const state: UpdateState = {
    channel,
    checkedAt: 0,
    phase: "idle",
    detail: null,
    availableVersion: null,
    notes: null,
  };
  instances.set(root, state);
  return state;
}

function busy(state: UpdateState) {
  return ["checking", "downloading", "staged"].includes(state.phase);
}
export function changeChannel(
  root: string,
  db: DatabaseHandle,
  channel: Channel,
  previous: Channel,
) {
  const state = stateFor(root, db);
  if (busy(state) || state.channel !== previous) return false;
  db.sqlite
    .prepare(
      "INSERT INTO instance_settings(key,value,updated_at) VALUES ('update.channel',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP",
    )
    .run(channel);
  instances.delete(root);
  return true;
}

// "0.2.0-dev.174" / "v0.2.0" -> comparable parts. A release tag is always
// newer than the same numbers with a -dev suffix.
export function compareVersions(left: string, right: string): number {
  const parse = (value: string) => {
    const cleaned = value.trim().replace(/^v/i, "");
    const [core, ...rest] = cleaned.split("-");
    const numbers = (core ?? "")
      .split(".")
      .map((part) => Number.parseInt(part, 10) || 0);
    const preRelease = rest.join("-");
    return { numbers, preRelease };
  };
  const a = parse(left);
  const b = parse(right);
  // FOUR segments, not three (Oskar, 2026-08-09). The build number is the
  // fourth: 0.4.0.8 is the eighth build of 0.4.0, and a release bumps the
  // third and resets it (0.4.1.0). Comparing only three would have made every
  // build of the same release compare EQUAL, so "there is a newer version"
  // would have answered no to all of them.
  for (let index = 0; index < 4; index += 1) {
    const difference = (a.numbers[index] ?? 0) - (b.numbers[index] ?? 0);
    if (difference !== 0) return difference > 0 ? 1 : -1;
  }
  if (a.preRelease === b.preRelease) return 0;
  // No suffix (a real release) beats any -dev/-rc suffix.
  if (!a.preRelease) return 1;
  if (!b.preRelease) return -1;
  return a.preRelease > b.preRelease ? 1 : -1;
}

export function isDeveloperInstall(repositoryRoot: string): boolean {
  return existsSync(resolve(repositoryRoot, ".git"));
}

export function getUpdateStatus(
  currentVersion: string,
  repositoryRoot: string,
  dataDirectory?: string,
  db?: DatabaseHandle,
): UpdateStatus {
  const state = stateFor(repositoryRoot, db);
  const developerInstall = isDeveloperInstall(repositoryRoot);
  let persistedResult: { message?: unknown; phase?: unknown } | null = null;
  if (dataDirectory) {
    try {
      persistedResult = JSON.parse(
        readFileSync(
          resolve(dataDirectory, "..", "config", "update-result.json"),
          "utf8",
        ),
      ) as { message?: unknown; phase?: unknown };
    } catch {
      persistedResult = null;
    }
  }
  const persistedMessage =
    typeof persistedResult?.message === "string"
      ? persistedResult.message
      : null;
  const persistedFailure =
    persistedResult?.phase === "rolled-back" ||
    persistedResult?.phase === "error";
  const updateAvailable = Boolean(
    state.availableVersion &&
    compareVersions(state.availableVersion, currentVersion) > 0,
  );
  return {
    currentVersion,
    channel: state.channel,
    availableVersion: state.availableVersion,
    updateAvailable,
    phase:
      state.phase === "idle" && !state.checkedAt && persistedFailure
        ? "error"
        : state.phase,
    detail: state.detail ?? (state.checkedAt ? null : persistedMessage),
    notes: state.notes,
    developerInstall,
  };
}

async function fetchLatestRelease(channel: Channel) {
  // One deadline for the whole check — headers AND body.
  const signal = AbortSignal.timeout(
    budgetMs("VAENYX_UPDATE_CHECK_TIMEOUT_MS", UPDATE_CHECK_TIMEOUT_MS),
  );
  try {
    const response = await fetch(releaseApi(channel), {
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "vaenyx-updater",
      },
      signal,
    });
    if (response.status === 404) {
      throw new Error("UPDATE_NO_RELEASE");
    }
    if (!response.ok) {
      throw new Error(`UPDATE_CHECK_FAILED:${response.status}`);
    }
    return pickRelease(await response.json(), channel, compareVersions);
  } catch (error) {
    if (isNetworkFailure(error)) {
      throw new Error("UPDATE_NETWORK_CHECK", { cause: error });
    }
    throw error;
  }
}

export async function checkForUpdate(
  currentVersion: string,
  repositoryRoot: string,
  dataDirectory?: string,
  db?: DatabaseHandle,
  background = false,
): Promise<UpdateStatus> {
  const state = stateFor(repositoryRoot, db);
  if (
    busy(state) ||
    (background && Date.now() - state.checkedAt < 6 * 60 * 60 * 1000)
  )
    return getUpdateStatus(currentVersion, repositoryRoot, dataDirectory, db);
  // Git-managed copies can explicitly preview a channel but never stage a ZIP.
  if (
    background &&
    isDeveloperInstall(repositoryRoot) &&
    state.channel === "stable"
  )
    return getUpdateStatus(currentVersion, repositoryRoot, dataDirectory, db);
  state.checkedAt = Date.now();
  state.availableVersion = null;
  state.notes = null;
  state.phase = "checking";
  state.detail = null;
  try {
    const release = await fetchLatestRelease(state.channel);
    state.availableVersion = release.version;
    state.notes = release.body?.slice(0, 2000) ?? null;
    state.phase = "idle";
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "UPDATE_NO_RELEASE") {
      // Not an error: there is simply nothing published yet.
      state.phase = "idle";
      state.detail = "No published release to update to yet.";
    } else {
      state.phase = "error";
      state.detail = ownerSafeErrorText(
        error,
        "update-launch",
        pushLanguage(),
      ).text;
    }
  }
  return getUpdateStatus(currentVersion, repositoryRoot, dataDirectory, db);
}

export async function downloadTo(
  url: string,
  destination: string,
): Promise<void> {
  const partial = `${destination}.part`;
  const stallMs = budgetMs("VAENYX_UPDATE_STALL_MS", UPDATE_DOWNLOAD_STALL_MS);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Every byte that arrives pushes the deadline back; silence trips it.
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(
      () => controller.abort(new Error("UPDATE_NETWORK_STALLED")),
      stallMs,
    );
  };
  arm();
  try {
    const response = await fetch(url, {
      redirect: "follow",
      headers: { "user-agent": "vaenyx-updater" },
      signal: controller.signal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`UPDATE_DOWNLOAD_FAILED:${response.status}`);
    }
    arm();
    const progress = new Transform({
      transform(chunk, _encoding, done) {
        arm();
        done(null, chunk);
      },
    });
    await pipeline(
      Readable.fromWeb(
        response.body as import("node:stream/web").ReadableStream,
      ),
      progress,
      createWriteStream(partial),
      { signal: controller.signal },
    );
    await rename(partial, destination);
  } catch (error) {
    // Never leave a half file behind: the next attempt must start clean.
    rmSync(partial, { force: true });
    if (controller.signal.aborted || isNetworkFailure(error)) {
      throw new Error("UPDATE_NETWORK_STALLED", { cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

// Unzip with the tar.exe that ships with Windows 10+ (also present on the
// Linux CI image), so there is no new dependency for one archive.
function extract(zipPath: string, into: string): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    mkdirSync(into, { recursive: true });
    const child = spawn("tar", ["-xf", zipPath, "-C", into], {
      stdio: "ignore",
    });
    child.on("error", rejectPromise);
    child.on("exit", (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`UPDATE_EXTRACT_FAILED:${code}`));
    });
  });
}

// Download, verify and stage the newest release. Returns once the package is
// ready to be applied; the caller restarts, and the watchdog applies it.
export async function stageUpdate(config: {
  dataDirectory: string;
  version: string;
  repositoryRoot: string;
  db?: DatabaseHandle;
  expectedVersion?: string;
  channel?: Channel;
}): Promise<UpdateStatus> {
  const state = stateFor(config.repositoryRoot, config.db);
  if (busy(state)) {
    return getUpdateStatus(
      config.version,
      config.repositoryRoot,
      config.dataDirectory,
      config.db,
    );
  }
  // A developer install is managed by git, and a zip update would fight with
  // it - overwriting tracked files and quietly burying uncommitted work. Say
  // so instead of doing damage.
  if (existsSync(resolve(config.repositoryRoot, ".git"))) {
    state.phase = "error";
    state.detail =
      "Use the local deployment script for this development checkout.";
    return getUpdateStatus(
      config.version,
      config.repositoryRoot,
      config.dataDirectory,
      config.db,
    );
  }
  if (
    (config.channel ?? "stable") !== state.channel ||
    (state.channel === "beta" && !config.expectedVersion) ||
    (config.expectedVersion &&
      config.expectedVersion !== state.availableVersion)
  ) {
    throw Error("UPDATE_CHANGED");
  }
  state.phase = "downloading";
  state.detail = "Downloading the update...";

  const updatesRoot = resolve(config.dataDirectory, "..", "updates");
  const stagedRoot = resolve(updatesRoot, "staged");
  const zipPath = resolve(updatesRoot, ASSET_NAME);
  try {
    const release = await fetchLatestRelease(state.channel);
    if (config.expectedVersion && release.version !== config.expectedVersion) {
      state.availableVersion = null;
      state.notes = null;
      state.phase = "idle";
      state.detail =
        pushLanguage() === "zh"
          ? "版本已更改，请重新检查。"
          : "The release changed. Check again.";
      return getUpdateStatus(
        config.version,
        config.repositoryRoot,
        config.dataDirectory,
        config.db,
      );
    }
    state.availableVersion = release.version;
    if (compareVersions(state.availableVersion, config.version) <= 0) {
      state.phase = "idle";
      state.detail = "Already up to date.";
      return getUpdateStatus(
        config.version,
        config.repositoryRoot,
        config.dataDirectory,
        config.db,
      );
    }
    const asset = release.assets?.find((item) => item.name === ASSET_NAME);
    if (!asset) {
      throw new Error("UPDATE_NO_ASSET");
    }

    rmSync(updatesRoot, { recursive: true, force: true });
    mkdirSync(updatesRoot, { recursive: true });
    await downloadTo(asset.browser_download_url, zipPath);

    // Verify against the hash published beside the package. A release
    // without one is refused rather than trusted.
    const hashAsset = release.assets?.find(
      (item) => item.name === HASH_ASSET_NAME,
    );
    if (!hashAsset) {
      throw new Error("UPDATE_NO_HASH");
    }
    const hashPath = resolve(updatesRoot, HASH_ASSET_NAME);
    await downloadTo(hashAsset.browser_download_url, hashPath);
    const expected =
      readFileSync(hashPath, "utf8").trim().split(/\s+/)[0] ?? "";
    const actual = sha256(zipPath);
    if (!expected || expected.toLowerCase() !== actual.toLowerCase()) {
      throw new Error("UPDATE_HASH_MISMATCH");
    }

    state.detail = "Checking the download...";
    await extract(zipPath, stagedRoot);
    // The package wraps everything in a single "Vaenyx" folder.
    const payload = resolve(stagedRoot, "Vaenyx");
    const base = existsSync(payload) ? payload : stagedRoot;
    for (const entry of REQUIRED_ENTRIES) {
      if (!existsSync(resolve(base, ...entry.split("/")))) {
        throw new Error(`UPDATE_INCOMPLETE:${entry}`);
      }
    }

    const source = readFileSync(
      resolve(base, "apps/server/src/config.ts"),
      "utf8",
    );
    if (source.match(/\bversion:\s*"([^"]+)"/)?.[1] !== release.version)
      throw Error("UPDATE_VERSION_MISMATCH");
    rmSync(
      resolve(config.dataDirectory, "..", "config", "update-result.json"),
      { force: true },
    );
    rmSync(zipPath, { force: true });
    // The apply step runs from the watchdog, after this server has exited.
    const configDirectory = resolve(config.dataDirectory, "..", "config");
    mkdirSync(configDirectory, { recursive: true });
    writeFileSync(
      resolve(configDirectory, "update-pending.json"),
      `${JSON.stringify(
        { version: state.availableVersion, source: base },
        null,
        2,
      )}\n`,
    );

    state.phase = "staged";
    state.detail =
      "Ready to install. Vaenyx will restart and finish the update.";
  } catch (error) {
    rmSync(updatesRoot, { recursive: true, force: true });
    state.phase = "error";
    state.availableVersion = null;
    state.notes = null;
    state.detail = ownerSafeErrorText(
      error,
      "update-launch",
      pushLanguage(),
    ).text;
  }
  return getUpdateStatus(
    config.version,
    config.repositoryRoot,
    config.dataDirectory,
    config.db,
  );
}
