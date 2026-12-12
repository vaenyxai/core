import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import { problem } from "../packages/relay-client/protocol.mjs";

// One local window can manage the connector at a time. A new pairing invalidates
// the prior session. Challenge requests cannot reset the failed-attempt limit.
export function createPairing({ showCode, now = Date.now }) {
  const issued = new Set();
  let challenge,
    expires = 0,
    attempts = 0,
    blockedUntil = 0;
  let token = "",
    sessionEnds = 0;
  function ready() {
    const at = now();
    if (at < blockedUntil)
      return { retryAfter: Math.ceil((blockedUntil - at) / 1000) };
    if (!challenge || expires <= at) {
      do {
        challenge = String(randomInt(100000000)).padStart(8, "0");
      } while (issued.has(challenge));
      issued.add(challenge);
      expires = at + 180000;
      showCode(challenge);
    }
    return { expires };
  }
  function pair(value) {
    const at = now();
    if (at < blockedUntil) return ready();
    if (!challenge || expires <= at) {
      ready();
      throw problem("new_code");
    }
    if (
      typeof value !== "string" ||
      !/^\d{8}$/.test(value) ||
      !timingSafeEqual(Buffer.from(value), Buffer.from(challenge))
    ) {
      if (++attempts >= 5) {
        attempts = 0;
        challenge = null;
        blockedUntil = at + 60000;
        return ready();
      }
      throw problem("incorrect_code");
    }
    challenge = null;
    attempts = 0;
    token = randomBytes(32).toString("base64url");
    sessionEnds = at + 30 * 60000;
    return { token, sessionEnds };
  }
  return {
    ready,
    pair,
    valid(header) {
      return !!token && sessionEnds > now() && header === "Bearer " + token;
    },
  };
}
