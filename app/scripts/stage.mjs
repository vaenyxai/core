import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
const source = readFileSync("../apps/server/src/config.ts", "utf8");
const version = source.match(
  /\bversion:\s*"(\d+\.\d+\.\d+\.\d+(?:-dev)?)"/,
)?.[1];
if (!version) throw Error("Expected a Vaenyx build version");
const parts = version.replace("-dev", "").split(".").map(Number);
if (parts[0] > 20 || parts[1] > 99 || parts[2] > 999 || parts[3] > 999) {
  throw Error("The release number needs a new mobile build numbering scheme");
}
const [major, minor, patch, revision] = parts;
const build = ((major * 100 + minor) * 1000 + patch) * 1000 + revision;
if (build < 1 || build > 2100000000) throw Error("Unsupported mobile build");
const iosVersion = parts.slice(0, 3).join(".");
const stamp = (path, changes) => {
  const previous = readFileSync(path, "utf8");
  let next = previous;
  for (const [pattern, value] of changes) {
    if (!next.match(pattern)) throw Error("Missing build setting in " + path);
    next = next.replace(pattern, value);
  }
  if (next !== previous) writeFileSync(path, next);
};
if (!process.argv.includes("--web-only")) {
  if (!process.argv.includes("--ios-only")) {
    stamp("android/app/build.gradle", [
      [/versionCode \d+/, "versionCode " + build],
      [/versionName "[^"]+"/, 'versionName "' + version + '"'],
    ]);
  }
  stamp("ios/App/App.xcodeproj/project.pbxproj", [
    [/MARKETING_VERSION = [\d.]+;/g, "MARKETING_VERSION = " + iosVersion + ";"],
    [
      /CURRENT_PROJECT_VERSION = [\d.]+;/g,
      "CURRENT_PROJECT_VERSION = " + (revision + 1) + ";",
    ],
  ]);
}
mkdirSync("dist", { recursive: true });
// Use .js in the packaged WebView. Older iOS versions do not always
// associate .mjs with a JavaScript MIME type.
for (const name of [
  "index.html",
  "mobile.css",
  "mobile.mjs",
  "phone.mjs",
  "connection.mjs",
]) {
  const content = readFileSync("src/" + name, "utf8");
  writeFileSync(
    "dist/" + name.replace(".mjs", ".js"),
    content.replaceAll('.mjs"', '.js"'),
  );
}
copyFileSync("../apps/web/public/vaenyx-mark.svg", "dist/mark.svg");
copyFileSync("../apps/web/src/ai-report.mjs", "dist/ai-report.js");
copyFileSync("../apps/web/src/ai-report.css", "dist/ai-report.css");
copyFileSync("../apps/web/src/themes.css", "dist/themes.css");
copyFileSync("THIRD_PARTY_LICENSES.md", "dist/THIRD_PARTY_LICENSES.md");
writeFileSync(
  "dist/version.js",
  "export default " + JSON.stringify(version) + ";\n",
);
