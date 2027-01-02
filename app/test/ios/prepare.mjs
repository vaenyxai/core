// Never instrument the source checkout, a device build or an archive.
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import assert from "node:assert/strict";

const read = path => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const once = (source, pattern, replacement) => {
  assert.equal(source.split(pattern).length, 2, "Simulator fixture no longer matches the app");
  return source.replace(pattern, replacement);
};
const dry = process.argv.includes("--verify");
const base = "ios/App/App/";
if (!dry) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.platform, "darwin");
  assert.equal(realpathSync("."), resolve(realpathSync(process.env.RUNNER_TEMP), "SimulatorApp"));
}
const view = base + "CapacitorView.swift";
const pickerFile = base + "ComputerPicker.swift";
const picker = once(read(pickerFile), 'let target = url.appendingPathComponent("v1/companion")',
  'let target = URL(string: "http://127.0.0.1:3196/v1/companion")!');
const connection = base + "public/connection.js";
let swift = once(read(view), "let open = pendingWorkspace", "SimulatorDriver.launch(self)\n        let open = pendingWorkspace");
swift = once(swift, "private let browser: WKWebView", "fileprivate let browser: WKWebView");
swift = once(swift, "origin: origin, hasConnectionMenu:", 'origin: URL(string: "http://127.0.0.1:3196")!, hasConnectionMenu:');
swift = once(swift, 'url.scheme == "https" && url.host == origin.host', 'url.scheme == origin.scheme && url.host == origin.host');
swift += "\n" + read("test/ios/Driver.swift");
const js = once(read(dry ? "src/connection.mjs" : connection), "const target = origin + path;", `
    if (origin !== "https://gaming.example.ts.net" && origin !== "https://home.example.ts.net" && origin !== "https://home.example.ts.net:8443") throw Error("fixture");
    const target = (origin.endsWith(":8443") ? "http://127.0.0.1:3197" : "http://127.0.0.1:3196") + path;`);
if (!dry) {
  writeFileSync(view, swift);
  writeFileSync(pickerFile, picker);
  writeFileSync(connection, js);
}
