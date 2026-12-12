# Vaenyx Lite

A local personal connector for one Windows user. Windows with Node.js 24 or later is required. There is no cloud account, background installation, model download or silent fallback. A local engine or a provider API can work independently. Personal subscription access needs your own Vaenyx with a dedicated, configured App profile on your private tailnet. Do not share it or use another App's key. Model traffic can leave your computer. Check provider terms, billing, retention, and training policies first.

## Start
1. Source tree only — run `node lite/build.mjs` from the project root. The standalone folder is `lite/dist`. Distribute this folder together with its license and checksum file. The version is inherited from Core.
2. Open `lite/Vaenyx-Lite.cmd` inside the built folder. The launcher asks Windows to open the local page once. If needed, open the address printed in the console. Enter the latest eight digits shown there. Keep the window open. The code works once for three minutes. Five failed attempts trigger a one-minute pause. Reloading after successful pairing requests a fresh code. Only the last paired tab can manage Lite, for up to 30 minutes. Never share the code.
3. Request a connection in a compatible app. Check the exact site, request number and operation in Lite. Connect one source, select the model, test and explicitly approve. Each test calls the selected model and can cost money. A web test requires a real W3C result. Local models support text only at an OpenAI-compatible loopback service. Verify your local service is trusted and where it processes data.
4. Return to the app within one minute. Access lasts ten minutes or ten calls, whichever comes first. Decline or revoke access from Lite. In-flight provider calls may finish and be billed. The tested connection stays in memory only for that exact origin and capability. A new request requires approval again. Revoke or Forget clears the connection. Closing Lite clears everything. There is no automatic retry. Never retry an ambiguous result without checking first.

## App Integration
Copy the client module and its relative dependency `packages/relay-client/protocol.mjs` into your own client build. Run in an HTTPS browser app or local development site on 127.0.0.1. Browser local network permission may be required. No cloud backend access. Only trusted apps on this computer should be used. The browser origin helps identify a website but is not proof of identity for native processes. Do not grant requests you did not initiate.

```js
import { requestLite } from "./lite/client.mjs";
const request = await requestLite("text_analysis"); // or "web_search"
showRequestNumber(request.id.slice(0, 8));
// Once approved, run inside the same page. null means still waiting.
const connection = await request.claim();
if (connection) {
  const answer = await connection.run("Summarise this public text.");
  display(answer.text);
}
```

No prompt history, business rules, credentials, tokens or settings are stored across processes. There is no database to back up. Restart the previous package to roll back. The API is intentionally a subset of Relay. Use the Lite helper for loopback access. Mobile pairing, document reading, automatic updates and public hosting are not provided by this connector.

## UI
Local B2C connection settings use the VAEF App Foundation 1.1.0 presentation profile. The order is Assign AI followed by Connect AI with Vaenyx, API and Local Models. Approval assigns one tested route for one app and capability. No cross-app credentials or automatic paid backup. The dark theme follows Vaenyx. Pinned upstream SHA-256 hashes are listed below. The local views module adds an ESLint browser globals comment.

- foundation.css B868C05C9BE576150B2F29AB81AA5F4D29924DB86B3F483C66FA0BFD9A47E4A5
- interactions.css A7C48BB9C221B2E56BB1888A5CEEE65453AD9216DF629776DD873D48FF241E39
- views.mjs B33C7D5B8D5705E01B2164594223DDABC91608A8C701DD85845D8794E5009A8D
