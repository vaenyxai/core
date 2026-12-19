import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { archiveIOS } from "./ios-archive.mjs";

const env = {
  VAENYX_IOS_BUNDLE_ID: "app.example.companion",
  VAENYX_IOS_TEAM_ID: "AB1234567C",
};
function fixture() {
  const config = JSON.stringify({ appId: env.VAENYX_IOS_BUNDLE_ID });
  const files = {
    "capacitor.config.json": config,
    "ios/App/App/capacitor.config.json": config,
    "../apps/server/src/config.ts": 'version: "1.2.3.4-dev"',
    "ios/App/App/public/version.js": 'export default "1.2.3.4-dev";\n',
    "ios/App/App.xcodeproj/project.pbxproj":
      "PRODUCT_BUNDLE_IDENTIFIER = app.example.companion;\n" +
      "MARKETING_VERSION = 1.2.3;\nCURRENT_PROJECT_VERSION = 5;\n",
  };
  const calls = [];
  const props = {
    CFBundleIdentifier: env.VAENYX_IOS_BUNDLE_ID,
    CFBundleVersion: "5",
    CFBundleShortVersionString: "1.2.3",
  };
  const io = {
    checkout: () => true,
    read: (file) => files[file],
    write: (file, data) => {
      files[file] = data;
    },
    list: (dir) => (dir.endsWith("export") ? ["Companion.ipa"] : ["App.app"]),
    output: () => "build path",
    run(tool, args) {
      calls.push([tool, ...args]);
      if (tool === "git") return "a".repeat(40);
      if (tool === "plutil") return props[args[1]];
    },
  };
  return { files, calls, props, io };
}

test("a standalone source zip does not require or borrow a Git checkout", () => {
  const { io, calls } = fixture();
  io.checkout = () => false;
  assert.equal(archiveIOS("darwin", env, io).sourceHead, null);
  assert.ok(!calls.some(([name]) => name === "git"));
});

test("archives and verifies both local signatures with no provisioning or upload flags", () => {
  const { io, files, calls } = fixture();
  const receipt = archiveIOS("darwin", env, io);
  assert.equal(receipt.ipa, join("build path", "export", "Companion.ipa"));
  assert.equal(receipt.build, "5");
  assert.equal(receipt.version, "1.2.3.4-dev");
  assert.deepEqual(
    JSON.parse(files[join("build path", "verified.json")]),
    receipt,
  );
  const xcode = calls.filter(([tool]) => tool === "xcodebuild");
  assert.equal(xcode.length, 2);
  assert.ok(xcode[0].includes("archive"));
  assert.ok(xcode[0].includes("DEVELOPMENT_TEAM=AB1234567C"));
  assert.ok(xcode[1].includes("-exportArchive"));
  assert.doesNotMatch(
    xcode.flat().join(" "),
    /allowProvisioning|authenticationKey|upload/i,
  );
  const plist = files[join("build path", "ExportOptions.plist")];
  assert.match(plist, /<key>method<\/key><string>app-store-connect<\/string>/);
  assert.match(plist, /<key>destination<\/key><string>export<\/string>/);
  assert.match(plist, /<key>signingStyle<\/key><string>automatic<\/string>/);
  assert.match(plist, /<key>uploadSymbols<\/key><false\/>/);
  assert.match(plist, /<key>manageAppVersionAndBuildNumber<\/key><false\/>/);
  const signatures = calls.filter(
    ([tool, , arg]) => tool === "codesign" && arg.startsWith("-R="),
  );
  assert.equal(signatures.length, 2);
  for (const call of signatures) {
    assert.match(call[2], /app\.example\.companion.*AB1234567C/);
  }
});

test("refuses wrong OS, incomplete settings, wrong app and stale synced content before execution", () => {
  const { io, files, calls } = fixture();
  assert.throws(() => archiveIOS("win32", env, io), /macOS/);
  assert.throws(() => archiveIOS("darwin", {}, io), /TEAM_ID/);
  assert.throws(
    () =>
      archiveIOS("darwin", { ...env, VAENYX_IOS_TEAM_ID: "injected<>!" }, io),
    /TEAM_ID/,
  );
  assert.throws(
    () => archiveIOS("darwin", { ...env, VAENYX_IOS_BUNDLE_ID: "" }, io),
    /BUNDLE_ID/,
  );
  assert.throws(
    () =>
      archiveIOS("darwin", { ...env, VAENYX_IOS_BUNDLE_ID: "app.other" }, io),
    /Bundle ID/,
  );
  const project = "ios/App/App.xcodeproj/project.pbxproj";
  files[project] += "PRODUCT_BUNDLE_IDENTIFIER = wrong.bundle;";
  assert.throws(
    () => archiveIOS("darwin", env, io),
    /PRODUCT_BUNDLE_IDENTIFIER/,
  );
  files["ios/App/App/public/version.js"] = 'export default "1.2.3.4";';
  assert.throws(() => archiveIOS("darwin", env, io), /sync:ios/);
  files["ios/App/App/capacitor.config.json"] = JSON.stringify({
    appId: env.VAENYX_IOS_BUNDLE_ID,
    server: { url: "https://example.invalid" },
  });
  assert.throws(() => archiveIOS("darwin", env, io), /packaged web assets/);
  assert.deepEqual(calls, []);
});

test("stops on archive, export, signature, missing IPA or build mismatch and never records success", () => {
  for (const reason of [
    "archive",
    "-exportArchive",
    "codesign",
    "empty",
    "build",
  ]) {
    const { io, files, props, calls } = fixture();
    const run = io.run;
    io.run = (tool, args) => {
      if (tool === reason || args.includes(reason)) throw Error(reason);
      return run(tool, args);
    };
    if (reason === "empty")
      io.list = (path) => (path.endsWith("export") ? [] : ["App.app"]);
    if (reason === "build") props.CFBundleVersion = "6";
    assert.throws(
      () => archiveIOS("darwin", env, io),
      /archive|exportArchive|codesign|exactly one|CFBundleVersion/,
    );
    if (reason === "codesign" || reason === "build")
      assert.ok(!calls.flat().includes("-exportArchive"));
    assert.equal(files[join("build path", "verified.json")], undefined);
  }
});

test("manual signing binds export and archive to the supplied App Store profile", () => {
  const { io, files, calls } = fixture();
  const profile = "Example App Store Distribution";
  archiveIOS("darwin", { ...env, VAENYX_IOS_PROFILE: profile }, io);
  assert.ok(calls.some((args) => args.includes("PROVISIONING_PROFILE_SPECIFIER=" + profile)));
  assert.ok(calls.some((args) => args.includes("CODE_SIGN_IDENTITY=Apple Distribution")));
  assert.match(files[join("build path", "ExportOptions.plist")],
    /<key>app\.example\.companion<\/key><string>Example App Store Distribution<\/string>/);
  assert.throws(() => archiveIOS("darwin", { ...env, VAENYX_IOS_PROFILE: "<unexpected>" }, fixture().io), /profile/);
});
