# App Connection Handover

Two modes share a private browser handover. Neither grants business access,
shares Owner memory or runs a model at connection time. Apps keep their own
identities, rules, data and results.

## Personal Connection

Use the shared client in [packages/relay-client](../packages/relay-client/README.md).
Start with an optional `account_scope` of 64 lowercase hex characters. The app
server assigns the stable opaque reference per origin, tenant and user.
Authenticate the actual user in the calling app on every operation. The reference
is a label for isolation, never proof of identity. The user supplies the Serve
address from App Relay. Never route customers through a shared Owner.

The optional computer number is a reversible encoding of the HTTPS Serve
origin with a typing check. Resolve it in the browser using the shared client.
Treat it as private address data. Never log or forward it to a public directory.
Scanning the address QR or entering the number starts the same approval flow.
No credential or subscription rights are encoded in either.

For phone approval only, include the optional form field `approval=phone`
with `account_scope`. The initial browser receives an HttpOnly, Secure,
SameSite=Strict host cookie scoped to this request and a redirect with a
`#phone` fragment. Keep that browser open. The request QR carries just
the same HTTPS approval address without the fragment. A signed-in Owner
on the same Tailscale identity must approve the site and account. That
phone gets only an acknowledgement. The original page uses same-origin
POST `/v1/relay/connect/:id/phone` with the receipt cookie and
`x-vaenyx-action: 1` to collect the pending status or one approved callback.
The same PKCE exchange, expiry and origin checks apply. This flow creates
no public endpoint for lookup and sends no model traffic through the phone.

With this field the Owner checks the site, account suffix and subscription.
Approval uses `profile_id: "new"`, the exact `confirmed_origin` and the server's
`personal.confirmation`. Exchange checks the unchanged offer and Tailscale login,
creates a fresh Relay profile and grants it an independent copy of the approved
subscription login on this computer. The app receives the usual response plus
`account_scope`. The subscription login stays on the computer. A personal key
cannot be selected for existing profile handover or administer credentials.

For authenticated requests send the bearer token and `X-Vaenyx-Account` matching
the scope, from the approved Origin and initiating Tailscale user. Each browser
record has its own encryption key. Switching accounts drops the active handle.
Revalidate before reopening a stored record. Disconnect clears that browser copy.
Revoke in App Relay to invalidate the grant at the computer.

Read `GET /v1/relay/routing` before running. For `selection: "configured"`, send
the exact current primary engine, model and routing_revision. A missing primary
means that following is unavailable. For `selection: "app"`, test the selected
subscription model via `POST /v1/relay/models/test` first. Send the tested model
and effort with the revision to `POST /v1/ai/run`. A text test only proves text.
Explicit model choices need evidence matching each requested capability,
including structured output, vision, PDF and web search. Retest previously
text-only choices before using those capabilities. Research keeps its separate
tool and budget checks. Browser task assignments never change the PC default.
The response identifies the revision and selection_source. A stale revision,
unapproved engine or failed test stops the request. No automatic retry or fallback.
Personal errors include `RELAY_CONNECT_IDENTITY_CHANGED`, `RELAY_CONNECT_SETTINGS_CHANGED`
and `RELAY_CONNECT_PERSONAL_REQUIRED`.

## Existing Profile Handover

Omit `account_scope` to use the original flow below. It hands over an existing
key without creating a profile or signing into a subscription.

## Start From The Calling App

- Use a secure HTTPS app origin. Save a fresh random state, a PKCE S256 verifier
  and the initiating app-user scope privately on the device before navigation.
- State and verifier must each be 43–128 base64url characters. The challenge is
  `BASE64URL(SHA256(ASCII(verifier)))`, exactly 43 characters. Never put the verifier
  in a URL, the confirmation page, logs or the form below.
- Submit a **top-level form POST**, not fetch, to the configured Vaenyx origin's
  `/v1/relay/connect/start`, using `application/x-www-form-urlencoded`:

The document initiating this form must use `Referrer-Policy: strict-origin`.
`no-referrer` (or cross-origin `same-origin`) makes a browser form POST's Origin
`null`, which is refused. Scope this policy to the initiating document; it sends
only the origin, never a path or query. Vaenyx applies the same policy only to its
exact `/?connect=<request_id>` HTML document for the return form. Other documents
and API responses retain `no-referrer`; Origin checks are never relaxed.

| Field                   | Value                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `version`               | `1`                                                                                 |
| `client_name`           | Requester's display name, up to 80 characters; not verified identity                |
| `client_origin`         | Exact canonical HTTPS origin, for example `https://app.example`                     |
| `return_uri`            | Fixed HTTPS return endpoint on that exact origin; no query, fragment or credentials |
| `state`                 | Fresh random state                                                                  |
| `code_challenge`        | S256 challenge                                                                      |
| `code_challenge_method` | `S256`                                                                              |

The browser Origin must match `client_origin`; the request must arrive over the
Owner's Tailnet. Duplicate/extra fields are refused. Start has no CORS access and
does not authorize a credential: it responds with 303 to `/?connect=<request_id>`.
This unpredictable request ID is not a handover code and cannot redeem a key.
Pending requests expire after five minutes; resource limits reject excess starts.

## Owner Confirmation And Return

Vaenyx requires an authenticated Owner in User Mode, displays the receiving
origin and return address, and requires selection of an enabled existing Relay
App. Opening the page does not approve it. Denial, expiry, changed profile or a
consumed request cannot be retried as an approval.

Approval snapshots the selected profile's key version. Vaenyx submits only
`code` and `state` to the bound `return_uri` by form POST. The code expires after
60 seconds and is never in a URL, clipboard, log or persisted request store.
Only an exact origin with a live Owner-approved grant gets exchange CORS access.

The receiving app must keep this return endpoint narrow: validate the configured
Vaenyx Origin, content type, size, exact field set and duplicate fields; use
no-store/no-referrer, strict CSP and no third-party resources or body logging.
Do not depend on a SameSite=Strict cookie accompanying the cross-site form POST.
Once back on the app origin, revalidate its current identity and permissions,
the initiating scope, state and pending expiry **before** exchanging. The return
must never create an app identity or imply business-data access.

## Browser Exchange

The browser sends JSON directly to `/v1/relay/connect/exchange` with credentials
omitted (no cookies), from the exact approved app origin over Tailnet:

```json
{
  "version": 1,
  "code": "<single-use-code>",
  "code_verifier": "<original-verifier>",
  "client_origin": "https://app.example",
  "return_uri": "https://app.example/connect/return"
}
```

On success the no-store response is
`{version:1, token, profile_id, profile_name, key_version}`. The token is the
existing App Key, not a subscription login or a new per-device authorization.
Exchange checks the exact origin/return address, S256 proof and fresh enabled
Relay profile/key version, and consumes the code atomically. A wrong origin,
wrong proof, replay, expiry, disable or key rotation never returns a key.
Restart discards all pending handovers. An unknown exchange outcome is not
automatically retried; start a new explicit connection instead.

Calling apps must keep credentials out of their code, cloud/shared model vaults,
URLs, logs, plaintext localStorage and Service Worker caches. A browser-local
encrypted store must bind the app's actual user/company scope and recheck it on
use; clear on explicit sign-out/account changes and report storage failure.
Browser encryption is not a hardware vault and cannot defeat same-origin XSS.
Refreshing may reuse a saved connection; clearing browser storage may remove it.
Disconnecting locally only clears that copy. Existing key rotation/revocation in
Vaenyx invalidates **all** copies for the App Profile.

Machine errors use `{error: "..."}` with `RELAY_TAILNET_REQUIRED` or
`RELAY_CONNECT_` followed by `INVALID_REQUEST`, `NOT_FOUND`, `EXPIRED`,
`ORIGIN_MISMATCH`, `PROOF_INVALID`, `PROFILE_CHANGED`, `TOKEN_UNAVAILABLE` or
`LIMIT`. Owner authentication/Custom Mode restrictions remain in force. No
successful connection implies that a chosen model or research capability was
tested; those still require explicit calls through the existing Relay contract.
