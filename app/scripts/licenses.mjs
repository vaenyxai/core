import { readFileSync, writeFileSync } from "node:fs";
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const packages = Object.entries(lock.packages).filter(([key]) => key);
const notices = ["# Vaenyx Companion Dependencies", "",
  "Capacitor and its plugins are MIT licensed. The camera plugin uses the MIT licensed [iOS](https://github.com/OutSystems/OSBarcodeLib-iOS) and [Android](https://github.com/OutSystems/OSBarcodeLib-Android) libraries. See [Gradle](https://github.com/gradle/gradle/blob/master/LICENSE) for the Apache-2.0 wrapper license.",
  "Android uses Google Play In-App Updates 2.1.0 under the [Play Core SDK terms](https://developer.android.com/guide/playcore/in-app-updates#terms-of-service).",
  "", "The inventory covers this isolated npm lock, including development tools. Review final native dependency reports and include their notices before distributing binaries.", "",
  "| npm dependency | Version | License |", "| --- | --- | --- |",
  ...packages.map(([key, data]) => "| " + key.split("node_modules/").at(-1) + " | " + data.version + " | " + data.license + " |"), ""];
for (const name of Object.keys(lock.packages[""].dependencies)) {
  const license = readFileSync("node_modules/" + name + "/LICENSE", "utf8");
  notices.push("## " + name, "", license.replaceAll("\r", "").trim(), "");
}
writeFileSync("THIRD_PARTY_LICENSES.md", notices.join("\n"));
