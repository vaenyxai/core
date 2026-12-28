import { randomBytes } from "node:crypto";
import { createPlanHost } from "./plan-host.mjs";

// This exchange runs inside the trusted host only. Never map HTTP request
// fields to issue(): the authority must first verify the Suite operation,
// local account, approved task and payload. Keep the operation off the wire.
export function workTickets({ now = Date.now, allowed }) {
  const records = new Map();
  function expire() {
    const time = now();
    for (const [key, entry] of records)
      if (entry.deadline <= time) records.delete(key);
  }
  const timer = globalThis.setInterval(expire, 5000);
  timer.unref();
  let closed = false;
  return {
    issue(operation) {
      expire();
      if (
        closed ||
        records.size >= 256 ||
        !operation ||
        !Number.isFinite(operation.sessionExpires) ||
        operation.sessionExpires <= now() ||
        operation.engine !== "openai-app-server" ||
        allowed(operation) !== true
      )
        return null;
      const key = "Bearer vxw1." + randomBytes(32).toString("base64url");
      const deadline = Math.min(now() + 60000, operation.sessionExpires);
      records.set(key, { deadline, grant: Object.freeze({ ...operation }) });
      return key;
    },
    consume(key) {
      const entry = records.get(key);
      records.delete(key);
      return entry && now() < entry.deadline ? entry.grant : null;
    },
    close() {
      closed = true;
      records.clear();
      globalThis.clearInterval(timer);
    },
  };
}

// Hand only host to Core or Lite. Retain issue inside the privileged
// integration. The personal Relay never receives either the grant or token.
export function createWorkConnection(authority, adapters) {
  const tickets = workTickets(authority);
  const service = createPlanHost(
    { ...authority, consume: tickets.consume },
    adapters,
  );
  return {
    issue: tickets.issue,
    host: {
      dispatch: service.dispatch,
      sweep: service.sweep,
      close() {
        tickets.close();
        service.close();
      },
    },
  };
}
