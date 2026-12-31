import type { DatabaseHandle } from "../../db/database.js";
export type Channel = "stable" | "beta";
export function readChannel(db?: DatabaseHandle): Channel {
  const row = db?.sqlite
    .prepare("SELECT value FROM instance_settings WHERE key='update.channel'")
    .get();
  return row?.value === "beta" ? "beta" : "stable";
}
const releases = "https://api.github.com/repos/vaenyxai/core/releases";
export function releaseApi(channel: Channel) {
  // Local test servers may return synthetic metadata. Asset URLs are still pinned below.
  if (process.env.VAENYX_UPDATE_API) return process.env.VAENYX_UPDATE_API;
  return channel === "beta" ? releases + "?per_page=100" : releases + "/latest";
}
type Asset = { name: string; browser_download_url: string };
type Release = { version: string; body?: string; assets: Asset[] };

// A distinct tag prefix keeps the v* formal release workflow out of Beta.
// The four numeric components remain compatible with existing phone clients.
function candidate(raw: unknown, channel: Channel): Release | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (
    r.draft !== false ||
    typeof r.tag_name !== "string" ||
    !Array.isArray(r.assets)
  )
    return null;
  const beta = r.prerelease === true;
  if (beta ? channel !== "beta" : r.prerelease !== false) return null;
  const m = (
    beta ? /^beta-(\d+\.\d+\.\d+\.[1-9]\d*)$/ : /^v(\d+\.\d+\.\d+\.0)$/
  ).exec(r.tag_name);
  if (
    !m?.[1] ||
    m[1]
      .split(".")
      .some((x) => !Number.isSafeInteger(Number(x)) || String(Number(x)) !== x)
  )
    return null;
  const assets: Asset[] = [];
  for (const name of ["vaenyx-setup.zip", "vaenyx-setup.zip.sha256"]) {
    const matches = r.assets.filter((a) => a?.name === name);
    const asset = matches[0];
    if (matches.length !== 1 || asset.state !== "uploaded" || !(asset.size > 0))
      return null;
    const expected =
      "https://github.com/vaenyxai/core/releases/download/" +
      r.tag_name +
      "/" +
      name;
    if (asset.browser_download_url !== expected) return null;
    assets.push({ name, browser_download_url: expected });
  }
  return {
    version: m[1],
    assets,
    ...(typeof r.body === "string" ? { body: r.body } : {}),
  };
}
export function pickRelease(
  input: unknown,
  channel: Channel,
  compare: (a: string, b: string) => number,
): Release {
  if ((channel === "beta") !== Array.isArray(input))
    throw Error("UPDATE_BAD_FEED");
  const rows = Array.isArray(input) ? input : [input];
  let best: Release | null = null;
  for (const row of rows) {
    const release = candidate(row, channel);
    if (release && (!best || compare(release.version, best.version) > 0))
      best = release;
  }
  if (!best) throw Error(rows.length ? "UPDATE_NO_ASSET" : "UPDATE_NO_RELEASE");
  return best;
}
