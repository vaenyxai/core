import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { activate, verify, newer } from "./lite-manager.mjs";

function slot(home, version, health = "ok") {
  const path = join(home, "versions", version);
  mkdirSync(join(path, "lite", "ui"), { recursive: true });
  const contents = {
    "lite/ui/index.html": "Ready",
    "lite/version.json": JSON.stringify({ edition: "lite", version }),
    "lite/server.mjs": `
      import { createServer } from "node:http";
      export function startLite({ port, version }) {
        const server = createServer((request, response) => {
          const body = request.url === "/health"
            ? { status: "${health}" }
            : { product: "Vaenyx", version, edition: "lite" };
          response.end(JSON.stringify(body));
        });
        server.listen(port, "127.0.0.1");
        return { server };
      }
    `,
  };
  const lines = Object.entries(contents).map(([name, value]) => {
    writeFileSync(join(path, name), value);
    return createHash("sha256").update(value).digest("hex") + "  " + name;
  });
  writeFileSync(join(path, "SHA256SUMS"), lines.join("\n") + "\n");
  return path;
}

test("Lite update policy rejects DEV builds, downgrade and invalid version strings", () => {
  assert.equal(newer("0.4.10.0", "0.4.9.0"), true);
  assert.equal(newer("0.4.10.0", "0.4.10.0"), false);
  assert.equal(newer("0.5.0.4-dev", "0.4.10.0"), false);
  assert.equal(newer("0.4.10.0", "1.0.0.0"), false);
  assert.throws(() => newer("../../x", "1.0.0.0"));
});

test("Lite checks data and startup before switching, keeps the old slot, and can restore it", async (t) => {
  const home = mkdtempSync(join(import.meta.dirname, "lite-fixture-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, "runtime"));
  const active = () =>
    JSON.parse(readFileSync(join(home, "runtime", "active.json"), "utf8"));
  const first = "0.4.1.0",
    second = "0.4.2.0";
  const dir = slot(home, first);
  await assert.rejects(verify(dir, second), /mismatch/);
  await activate(home, first);
  assert.deepEqual(active(), { current: first, previous: null });
  slot(home, "0.4.3.0", "degraded");
  await assert.rejects(activate(home, "0.4.3.0"), /health check/);
  assert.equal(active().current, first);
  const tampered = slot(home, "0.4.4.0");
  writeFileSync(
    join(tampered, "lite", "server.mjs"),
    "throw Error('not executed');",
  );
  await assert.rejects(activate(home, "0.4.4.0"), /checksum/);
  assert.equal(active().current, first);
  slot(home, second);
  await activate(home, second);
  await activate(home, second);
  assert.deepEqual(active(), { current: second, previous: first });
  await activate(home, active().previous);
  assert.deepEqual(active(), { current: first, previous: second });
});
