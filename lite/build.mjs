import {
  copyFileSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  readdirSync,
  lstatSync,
} from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import process from "node:process";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "lite/dist");
const version = readFileSync(
  resolve(root, "apps/server/src/config.ts"),
  "utf8",
).match(/version:\s*"(\d+\.\d+\.\d+\.\d+(?:-dev)?)"/)?.[1];
if (!version) throw Error("Unknown Core version");
const files = [
  "LICENSE",
  "TRADEMARKS.md",
  "lite/Vaenyx-Lite.cmd",
  "lite/README.md",
  "packages/suite-host/suite.mjs",
  "packages/suite-host/company-api.mjs",
  "packages/suite-host/company-local.mjs",
  "packages/suite-host/company-local.ps1",
  "packages/suite-host/company-control.mjs",
  "packages/suite-host/company-route.mjs",
  "packages/suite-host/company-vault.mjs",
  "packages/suite-host/company-vault.ps1",
  "packages/suite-host/installed.mjs",
  "packages/suite-host/codex-pipe.mjs",
  "packages/suite-host/personal.mjs",
  "packages/suite-host/suite-route.mjs",
  "packages/suite-host/host.mjs",
  "packages/suite-host/plan.mjs",
  "packages/suite-host/plan-host.mjs",
  "packages/suite-host/work-route.mjs",
  "packages/suite-host/work-connection.mjs",
  "packages/suite-host/work-models.mjs",
  "packages/suite-host/plan-login.mjs",
  "packages/suite-host/plan-page.mjs",
  "packages/suite-host/plan-review.mjs",
  ...[
    "server",
    "pairing",
    "adapters",
    "sessions",
    "client",
    "codex-pipe",
    "personal",
    "phone",
    "phone-network",
  ].map((name) => "lite/" + name + ".mjs"),
  ...[
    "app.mjs",
    "phone-ui.mjs",
    "foundation.css",
    "theme.css",
    "interactions.css",
    "index.html",
    "views.mjs",
  ].map((name) => "lite/ui/" + name),
  ...[
    "client",
    "direct",
    "protocol",
    "provider-definitions",
    "provider-wire",
    "providers",
    "search",
  ].map((name) => "packages/relay-client/" + name + ".mjs"),
];
const qrFile = "lite/ui/qr.mjs";
const allowed = new Set([...files, qrFile, "lite/version.json", "SHA256SUMS"]);
function check(dir, prefix = "") {
  if (!existsSync(dir)) return;
  if (lstatSync(dir).isSymbolicLink())
    throw Error("Linked destination refused");
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const name = prefix + item.name;
    if (item.isDirectory()) check(resolve(dir, item.name), name + "/");
    else if (!item.isFile() || !allowed.has(name))
      throw Error("Unexpected file in Lite output");
  }
}
check(dist);
for (const name of files) {
  const target = resolve(dist, name);
  mkdirSync(resolve(target, ".."), { recursive: true });
  copyFileSync(resolve(root, name), target);
}
writeFileSync(
  resolve(dist, "lite/version.json"),
  JSON.stringify({ version, edition: "lite" }),
);
const qr = stripTypeScriptTypes(
  readFileSync(resolve(root, "apps/web/src/qr.ts"), "utf8"),
  { mode: "transform" },
);
if (
  !qr.includes("export function encodeQr(") ||
  !qr.includes("export function qrSvgPath(")
)
  throw Error("Missing QR encoder");
writeFileSync(resolve(dist, qrFile), qr);
const hashes = [...files, qrFile, "lite/version.json"].map(
  (name) =>
    createHash("sha256")
      .update(readFileSync(resolve(dist, name)))
      .digest("hex") +
    "  " +
    name,
);
writeFileSync(resolve(dist, "SHA256SUMS"), hashes.join("\n") + "\n");
process.stdout.write("Built Vaenyx Lite " + version + " in lite/dist\n");
