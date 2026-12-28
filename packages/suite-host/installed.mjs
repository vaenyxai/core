import { createHash } from "node:crypto";
import { readFileSync, lstatSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createSuiteHost } from "./suite.mjs";
import { launchPlan } from "./codex-pipe.mjs";

const digest = (v) => createHash("sha256").update(v).digest("hex");
function check(ok) {
  if (!ok) throw Error("work_installation_unavailable");
}

// Registration IDs are public OAuth client identifiers. No email, provider
// subject, Suite identifiers, prompts, access or refresh tokens go to disk.
export function registrationStore(dir, hostId, suiteOrigin) {
  check(
    /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      hostId,
    ),
  );
  const file = (m) =>
    resolve(
      dir,
      digest(JSON.stringify([hostId, suiteOrigin, m.company, m.member])) +
        ".registration",
    );
  const fingerprint = (subject) => digest(JSON.stringify([hostId, subject]));
  function prior(m) {
    try {
      const path = file(m);
      check(lstatSync(path).isFile());
      const record = JSON.parse(readFileSync(path, "utf8"));
      check(
        typeof record.registration === "string" &&
          /^[\w-]{1,160}$/.test(record.registration) &&
          /^[a-f0-9]{64}$/.test(record.fingerprint),
      );
      return {
        ...m,
        hostId,
        registration: record.registration,
        subjectFingerprint: record.fingerprint,
      };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return {
    hostId,
    prior,
    bind(m, identity) {
      check(
        identity.hostId === hostId && identity.registration && identity.subject,
      );
      const old = prior(m);
      const hash = fingerprint(identity.subject);
      if (old)
        return (
          old.registration === identity.registration &&
          old.subjectFingerprint === hash
        );
      writeFileSync(
        file(m),
        JSON.stringify({
          registration: identity.registration,
          fingerprint: hash,
        }),
        { mode: 0o600, flag: "wx" },
      );
      return true;
    },
  };
}
export function installedSuite(edition, version, root) {
  try {
    const dir = resolve(root, "private/work-plan");
    check(lstatSync(dir).isDirectory());
    const config = resolve(dir, "config.json");
    check(lstatSync(config).isFile());
    const { suiteOrigin, hostId } = JSON.parse(readFileSync(config, "utf8"));
    const binary = resolve(dir, "codex-plan.exe");
    const verify = () =>
      check(
        lstatSync(binary).isFile() &&
          digest(readFileSync(binary)) ===
            "1ced3037c27ab68bd7e53e7ef5801293fea743ec7474b6318d2788c8d0bbf9a2",
      );
    verify();
    return createSuiteHost({
      edition,
      suiteOrigin,
      version,
      store: registrationStore(dir, hostId, suiteOrigin),
      launch(access) {
        verify();
        return launchPlan(access, dir);
      },
    });
  } catch {
    // An absent or incomplete installation must not interfere with personal use.
    return undefined;
  }
}
