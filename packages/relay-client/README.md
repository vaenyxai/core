# Vaenyx Relay Client

One dependency-free native ES-module client for all calling apps. The existing
Relay v2 API exposes text, structured output, vision, documents, search and
research through the same endpoints. Implemented capability availability comes
from the Relay catalogue/profile, never from an app-name switch.

- connect.mjs: Owner-approved PKCE handover, current-authority checks and replay protection.
- vault.mjs: encrypted browser storage with stable identity scope, revision and epoch guards.
- protocol.mjs: bounded body deadlines, credential-free requests, safe errors and secret-echo rejection.
- return.mjs: strict shared callback form validation.

The app supplies its client name, return path, HTTPS Relay origin and an
authorize hook which verifies its own signed-in user/company or management
session. App authorization is never inferred from a Relay connection. The
browser store takes an explicit database name and record name; the app retains
its existing namespace so updates preserve saved records.

Business prompts, evidence validation, workflows, model assignment, budgets and
research journals belong to the calling app. The transport accepts any supported
Relay request; it does not encode a property, email or other product workflow.
Unknown execution never implies cancellation or permission to repeat a model call.

Use scripts/Vaenyx-Sync-Relay-Client.mjs to vendor a fixed version into an app's
static module tree and server source tree. Commit the generated manifest. Use
--check in consumer tests to reject drift. Consumers ship local files; no remote
JavaScript or automatic latest-version update is used. Credentials never enter
the SDK source, manifests or synchronization process.

## Personal Connection In A Browser

Sync client 1.9.0 with `scripts/Vaenyx-Sync-Relay-Client.mjs` into a pinned
first-party module directory. Each household connects its own computer.
Use a dedicated HTTPS settings page with `Referrer-Policy: strict-origin`.
Allow the user's approved HTTPS Tailscale origin for form submission and
requests. Keep the return page free of analytics, body logging and caching.

The only identity adapter is the app's own authenticated endpoint. Check
current tenant, user and permissions for each operation. For writes enforce
the app's normal CSRF protection. Return version 1, client_origin, return_uri,
scope and session_binding. Generate separate opaque 64-character lowercase hex
references for the stable tenant/user scope and the current session. Do not
return cookies, session tokens, email or passwords. Optional relay_origin pins
a previously verified private address. Never accept an identity from a form.

```js
// Browser module shared by settings and the same-origin return document.
import { createPersonalRelay } from "./personal.mjs";
import { mountPersonalRelay, finishPersonalReturn } from "./personal-ui.mjs";

export async function connectSettings(authorize, root, lang) {
  const relay = await createPersonalRelay({
    authorize, clientName: document.title, returnPath: "/ai/return",
    jobs: [
      { id: "summary", label: "Summary" },
      { id: "reply", label: "Reply" },
      { id: "read", label: "Read PDF", capability: "document_analysis" },
      { id: "find", label: "Search", capability: "web_search" },
    ],
  });
  if (document.getElementById("vaenyx-return")) {
    await finishPersonalReturn(relay);
    location.replace("/settings/ai");
    return;
  }
  const unmount = await mountPersonalRelay(root, relay, { lang });
  return { relay, unmount };
}
```

On the app server route POST /ai/return to the shared response helper.
Use the app's configured canonical origin. The module served at the given
path calls connectSettings with the same trusted authorize adapter.
Handle failed returns with a link back to settings. Do not resend a code.

```js
import { personalReturnPage } from "./return.mjs";

export function callback(request, origin) {
  return personalReturnPage(request, {
    origin, returnPath: "/ai/return", modulePath: "/ai/connect.mjs",
  });
}
```

The helper checks the private address format. The browser matches the exact
initiating PC, single-use state and current session before exchange. For QR
support supply a scan function that returns the scanned address to the mount.
The number field also accepts the address. Both are resolved locally.
Never submit a number to a remote lookup service or treat it as authorization.
The shared panel checks private access on Continue, without credentials or a
new approval request. If the check fails, the input stays in the open panel
for Check Again. The panel separates offline hints, a denied local-network
permission, a private-network refusal, and an unrecognized response. If a
saved connection fails to load over the network, it can make one anonymous
four-second check to that same PC. A user can compare after pausing another
VPN when safe. A change in reachability suggests a possible conflict only.
Neither the check nor the comparison submits a job, edits network settings,
or discards a grant. Ship the pinned modules together and refresh your app's
asset cache when upgrading. No new permission or external service is needed.
The check recognizes the existing private `/v1/relay/profile` response. Give
the browser time to ask for local-network permission before starting approval.
Apps can supply `beforeConnect` to stop navigation when they have unsaved edits.
The optional phone button uses `approval=phone` on the personal start form.
The phone confirms the request on the same private network. The app callback,
PKCE exchange and encrypted grant stay in the requesting browser. An app with
no previously trusted address first needs the computer number or address.
Unmount and discard handles on account switches, and recreate for the
current account. Call relay.disconnect() before explicit sign-out on a
shared device. The user can also revoke the grant on the computer.

Call `relay.run({task:"summary", capability:"text_analysis", prompt})` from the
authorized app. The client reads routing before every job. With the optional
`jobs` list it matches `task` to a stable job ID. If your task name differs,
pass the job ID as the second argument of `run`. Unknown jobs and mismatched
capabilities stop before a call. Omit the list for legacy default routing.
The reserved ID `default` selects the app default. Use `relay.test(choice, id)`
and call the returned `apply()` only after explicit selection. A successful
test alone preserves the current assignment. Use `relay.choose(null, id)`
to clear a job, or omit the ID to clear the app default. Clearing a job choice
inherits the app selection. Clearing the app selection follows Vaenyx.
This route is subscription-only. It never triggers paid backup. Old manual
connections and Direct API remain separate. See the
[connection protocol](../../docs/relay-connect.md) for the wire contract.

## Two Independent Routes

The local Vaenyx instance owns each Relay App profile's selected engine/model. Use selection: "configured" and send task requirements; GET /v1/relay/routing reports its revision. An explicitly selected old client remains compatible until that App is configured; then it cannot override the Owner's choice.

Direct API uses createDirectClient from direct.mjs, independently of Vaenyx availability. Provider adapters are generated from the same Core TypeScript source with Vaenyx-Build-Relay-Providers.mjs. Never edit generated adapter files. New model IDs are discovered dynamically; protocol changes require a pinned SDK rollout.

createAIClient from routes.mjs requires a durable, scope-bound journal. Automatic paid fallback is off by default. Enabling it also requires a selected compatible Direct API backup, explicit paid authorization, a positive budget/maximum cost and trusted atomic bounded-budget reservation/settlement callbacks. Unknown dispatch outcomes block backup and repeat dispatch. The caller remains responsible for authorization, secret storage, business validation and an honest named-switch UI.
## Optional App Actions

In a trusted, connected app use `createActionClient(relayClient)` from `actions.mjs` with its own Relay client. After the user opts in, call `register([{id:"item.read", label:"Read Item", kind:"read"}])`. Up to eight actions can be active for ten minutes. Registering identical definitions does not extend the expiry. Use `register([])` to withdraw them.

Call `claim()` while the app is ready. A null response means there is no request. Check the action ID, declared kind, expiry and local business permissions before executing a known function once. Never evaluate input. Each request needs fresh approval in Vaenyx. Respond within two minutes of approval using `complete(id, ok, result)`. Only an identical receipt may be retried. If the outcome is unknown, reconcile it in the app. Never rerun the action automatically. Input and response limits are 500 and 4,000 characters of plain text. Keep secrets out of both. Detection is incomplete.
