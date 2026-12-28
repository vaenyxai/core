// Local-only adapter. The trusted host supplies member authorization,
// protected registration metadata, an on-device browser and budget checks.
// No network listener, credential transfer or login URL is exposed to Apps.
import { createHost } from "./host.mjs";
import { planWorker } from "./plan.mjs";
import { startLocalPlan } from "./plan-login.mjs";

export function createPlanHost(
  {
    consume,
    allowed,
    now,
    hostId,
    prior,
    openBrowser,
    bind,
    current,
    quota,
    version,
  },
  { start = startLocalPlan, launch } = {},
) {
  const holders = new Map();
  return createHost({
    consume,
    allowed,
    now,
    open: async (generation, owner) => {
      const member = Object.freeze({ ...owner });
      let pending,
        closed = false,
        held,
        expiry;
      const release = () => {
        closed = true;
        pending?.cancel();
        globalThis.clearTimeout(expiry);
        if (held && holders.get(held) === generation) holders.delete(held);
      };
      const active = () => !closed && current(member, generation) === true;
      const worker = planWorker(
        {
          owner: member,
          version,
          quota,
          current: (_owner, registration, subject) =>
            active() &&
            holders.get(subject) === generation &&
            current(member, generation, { registration, subject }) === true,
          async authorize() {
            if (!active()) throw Error("denied");
            const saved = await prior(member);
            if (!active()) throw Error("denied");
            pending = await start({
              owner: member,
              prior: saved,
              hostId,
              current: active,
            });
            if (!active()) throw Error("denied");
            // openBrowser must dispatch to this member's own local session.
            await openBrowser(member, pending.url);
            const grant = await pending.result;
            if (
              !grant ||
              !active() ||
              grant.company !== member.company ||
              grant.member !== member.member ||
              !grant.subject ||
              grant.hostId !== hostId ||
              holders.has(grant.subject) ||
              !(grant.expires > Date.now())
            )
              throw Error("denied");
            held = grant.subject;
            holders.set(held, generation);
            const { subject, registration } = grant;
            // Bind only validated identity metadata. Access and refresh tokens
            // must never enter the Suite database, caller or application logs.
            if (
              (await bind(member, generation, {
                subject,
                registration,
                hostId,
              })) !== true ||
              !active()
            )
              throw Error("denied");
            expiry = globalThis.setTimeout(
              () => {
                worker.close();
                release();
              },
              Math.max(0, grant.expires - Date.now()),
            );
            expiry.unref();
            return grant;
          },
        },
        launch && ((access) => launch(access, member, generation)),
      );
      return {
        ...worker,
        close() {
          worker.close();
          release();
        },
        async connect() {
          try {
            return await worker.connect();
          } catch {
            release();
            throw Error("plan_unavailable");
          }
        },
        valid: () => active(),
      };
    },
  });
}
