// Local Mac only. Run npm run sync:ios first. Xcode must already have
// this team's signing identities, certificates and profiles installed.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";

const root = resolve(import.meta.dirname, "..");
const project = "ios/App/App.xcodeproj";
const local = {
  checkout: () => existsSync(resolve(root, "../.git")),
  read: (path) => readFileSync(resolve(root, path), "utf8"),
  write: (path, content) =>
    writeFileSync(path, content, { flag: "wx", mode: 0o600 }),
  list: readdirSync,
  output: () => mkdtempSync(join(tmpdir(), "Vaenyx-iOS-")),
  run(tool, args) {
    const output = execFileSync("/usr/bin/" + tool, args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", tool === "xcodebuild" ? "inherit" : "pipe", "inherit"],
    });
    return output?.trim();
  },
};

function settings(env, read) {
  const team = env.VAENYX_IOS_TEAM_ID;
  const bundle = env.VAENYX_IOS_BUNDLE_ID;
  if (!team || !/^[A-Z0-9]{10}$/.test(team)) {
    throw Error("Set VAENYX_IOS_TEAM_ID to the 10-character Apple Team ID.");
  }
  if (!bundle || !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(bundle)) {
    throw Error("Set VAENYX_IOS_BUNDLE_ID to the registered Bundle ID.");
  }
  for (const file of [
    "capacitor.config.json",
    "ios/App/App/capacitor.config.json",
  ]) {
    const config = JSON.parse(read(file));
    if (config.appId !== bundle || config.server?.url) {
      throw Error(
        "Expected the registered Bundle ID and packaged web assets in " + file,
      );
    }
  }
  const version = read("../apps/server/src/config.ts").match(
    /\bversion:\s*"((\d+\.\d+\.\d+)\.(\d+)(?:-dev)?)"/,
  );
  const stale = "Run npm run sync:ios in app/ before archiving.";
  if (
    !version ||
    read("ios/App/App/public/version.js").trim() !==
      "export default " + JSON.stringify(version[1]) + ";"
  )
    throw Error(stale);
  const marketing = version[2];
  const build = String(Number(version[3]) + 1);
  const source = read(project + "/project.pbxproj");
  for (const [key, expected] of Object.entries({
    PRODUCT_BUNDLE_IDENTIFIER: bundle,
    MARKETING_VERSION: marketing,
    CURRENT_PROJECT_VERSION: build,
  })) {
    const values = [
      ...source.matchAll(
        new RegExp("\\b" + key + '\\s*=\\s*"?([^";\\s]+)"?;', "g"),
      ),
    ];
    if (!values.length || values.some((entry) => entry[1] !== expected)) {
      throw Error("Check Xcode " + key + ". " + stale);
    }
  }
  const profile = env.VAENYX_IOS_PROFILE;
  if (profile !== undefined && !/^[A-Za-z0-9 _.-]{1,100}$/.test(profile)) {
    throw Error("Invalid App Store provisioning profile name.");
  }
  return { team, bundle, marketing, build, version: version[1], ...(profile ? { profile } : {}) };
}

// Xcode reads an explicit local export destination. Never pass provisioning,
// device registration, upload or App Store authentication flags.
function exportOptions({ team, bundle, profile }) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<plist version="1.0"><dict>',
    "<key>destination</key><string>export</string>",
    "<key>method</key><string>app-store-connect</string>",
    "<key>signingStyle</key><string>" + (profile ? "manual" : "automatic") + "</string>",
    ...(profile ? [
      "<key>signingCertificate</key><string>Apple Distribution</string>",
      "<key>provisioningProfiles</key><dict><key>" + bundle + "</key><string>" + profile + "</string></dict>",
    ] : []),
    "<key>teamID</key><string>" + team + "</string>",
    "<key>manageAppVersionAndBuildNumber</key><false/>",
    "<key>uploadSymbols</key><false/>",
    "</dict></plist>",
  ].join("\n");
}

function singleEntry(io, parent, suffix) {
  const names = io.list(parent).filter((name) => name.endsWith(suffix));
  if (names.length !== 1)
    throw Error("Expected exactly one " + suffix + " in " + parent);
  return join(parent, names[0]);
}

function verifyApp(io, parent, info) {
  const app = singleEntry(io, parent, ".app");
  const requirement =
    'anchor apple generic and identifier "' +
    info.bundle +
    '" and certificate leaf[subject.OU] = "' +
    info.team +
    '"';
  io.run("codesign", ["--verify", "--strict", "--deep", app]);
  io.run("codesign", ["--verify", "-R=" + requirement, app]);
  for (const [key, expected] of Object.entries({
    CFBundleIdentifier: info.bundle,
    CFBundleShortVersionString: info.marketing,
    CFBundleVersion: info.build,
  })) {
    const actual = io.run("plutil", [
      "-extract",
      key,
      "raw",
      "-o",
      "-",
      join(app, "Info.plist"),
    ]);
    if (actual !== expected) throw Error("Unexpected signed app " + key);
  }
}

export function archiveIOS(platform, env, io = local) {
  if (platform !== "darwin")
    throw Error("iOS packaging requires macOS with Xcode.");
  const info = settings(env, io.read);
  // A source-only export has no .git directory. Never pick up a parent
  // checkout's identity or invent a commit for an extracted package.
  const revision = io.checkout?.()
    ? io.run("git", ["rev-parse", "--verify", "HEAD"])
    : null;
  const output = io.output();
  const archive = join(output, "Vaenyx.xcarchive");
  const options = join(output, "ExportOptions.plist");
  const destination = join(output, "export");
  io.write(options, exportOptions(info));
  io.run("xcodebuild", [
    "-project",
    project,
    "-scheme",
    "App",
    "-configuration",
    "Release",
    "-destination",
    "generic/platform=iOS",
    "-archivePath",
    archive,
    "-derivedDataPath",
    join(output, "DerivedData"),
    "CODE_SIGN_STYLE=" + (info.profile ? "Manual" : "Automatic"),
    "DEVELOPMENT_TEAM=" + info.team,
    ...(info.profile ? ["CODE_SIGN_IDENTITY=Apple Distribution", "PROVISIONING_PROFILE_SPECIFIER=" + info.profile] : []),
    "archive",
  ]);
  verifyApp(io, join(archive, "Products", "Applications"), info);
  io.run("xcodebuild", [
    "-exportArchive",
    "-archivePath",
    archive,
    "-exportPath",
    destination,
    "-exportOptionsPlist",
    options,
  ]);
  const ipa = singleEntry(io, destination, ".ipa");
  const unpacked = join(output, "verification");
  io.run("ditto", ["-x", "-k", ipa, unpacked]);
  verifyApp(io, join(unpacked, "Payload"), info);
  const receipt = { ...info, sourceHead: revision, archive, ipa };
  io.write(
    join(output, "verified.json"),
    JSON.stringify(receipt, null, 2) + "\n",
  );
  return receipt;
}

if (import.meta.main) {
  try {
    const result = archiveIOS(process.platform, process.env);
    process.stdout.write("Verified local iOS export\n" + result.ipa + "\n");
  } catch (error) {
    process.stderr.write(error.message + "\n");
    process.exitCode = 1;
  }
}
