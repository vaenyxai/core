import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import process from "node:process";

// This source-tree gate never rewrites a native project, signs or publishes.
// A packaged Core installation uses npm run build and needs neither sibling.
const version = readFileSync("apps/server/src/config.ts", "utf8").match(
  /\bversion:\s*"(\d+\.\d+\.\d+\.\d+(?:-dev)?)"/,
)?.[1];
if (!version) throw Error("Missing Core version");
const run = (args, cwd = ".") =>
  execFileSync(process.execPath, args, { stdio: "inherit", cwd });
run([
  "--test",
  "lite/lite.test.mjs",
  "lite/personal.test.mjs",
  "lite/phone.test.mjs",
  "app/test/connection.test.mjs",
  "app/scripts/ios-archive.test.mjs",
  "scripts/installer/lite-manager.test.mjs",
]);
run(["lite/build.mjs"]);
run(["scripts/stage.mjs", "--web-only"], "app");
const lite = JSON.parse(readFileSync("lite/dist/lite/version.json", "utf8"));
const phone = readFileSync("app/dist/version.js", "utf8").trim();
if (
  lite.edition !== "lite" ||
  lite.version !== version ||
  phone !== "export default " + JSON.stringify(version) + ";"
) {
  throw Error("Edition version mismatch");
}
process.stdout.write(
  "Core, Lite and companion assets agree on " + version + "\n",
);
