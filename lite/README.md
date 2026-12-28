# Vaenyx Lite

A local personal connector for one Windows user. Windows with Node.js 24 or later is required. There is no cloud account, background installation, model download or silent fallback. A local engine or a provider API can work independently. For direct ChatGPT access use the optional local Codex installation described below. A separate private-network connection requires your own Vaenyx and a dedicated, configured App profile on your private tailnet. Do not share it or use another App's key. Model traffic can leave your computer. Check provider terms, billing, retention, and training policies first.

## Start
1. Source tree only — run `node lite/build.mjs` from the project root. The standalone folder is `lite/dist`. Distribute this folder together with its license and checksum file. The version is inherited from Core.
2. Open `lite/Vaenyx-Lite.cmd` inside the built folder. The launcher asks Windows to open the local page once. If needed, open the address printed in the console. Enter the latest eight digits shown there. Keep the window open. The code works once for three minutes. Five failed attempts trigger a one-minute pause. Reloading after successful pairing requests a fresh code. Only the last paired tab can manage Lite, for up to 30 minutes. Never share the code.
3. Choose **Ask a Question** or **Search the Web** directly in Lite, or request a connection in a compatible app. Check the exact site, request number and operation in Lite. Connect one source, select the model, test and explicitly approve. Each test calls the selected model and can cost money. A web test requires a real W3C result. Local models support text only at an OpenAI-compatible loopback service. Verify your local service is trusted and where it processes data.
4. Enter your question in Lite, or return to the requesting app within one minute. Access lasts ten minutes or ten calls, whichever comes first. Decline or revoke access from Lite. In-flight provider calls may finish and be billed. The tested connection stays in memory only for that exact origin and capability. Direct ChatGPT sign-in ends with that one grant. A new request requires approval again. Revoke or Forget clears the connection. Closing Lite clears everything. There is no automatic retry. Never retry an ambiguous result without checking first.

## Work App Server

After unlocking Lite on a configured computer, choose **AI App Server → Manage Connections In Suite**. Select **Lite**, sign in with your own ChatGPT account and approve each app separately. Keep Suite open and test each task in the app. Only local text tasks are supported. Your plan allowance and any enabled extra credits may be used. Disconnect in Suite. A restart requires reconnection. This does not grant other devices access or change the personal CLI.

Company owners can refresh the model list in Suite under **Default Assign**. Previewing does not change a selection. **Apply To All** publishes Primary recommendations for compatible tasks. Each person needs their own connection and a successful task test. Secondary choices stay unchanged.

## Optional ChatGPT Sign-In

- Only for your personal, non-commercial use in Lite or a trusted personal app on this computer's HTTP loopback. No hosted service, shared account, phone, or commercial access to this login. Check [OpenAI's app-server guidance](https://developers.openai.com/codex/app-server/#auth-endpoints) before use. Lite does not implement direct Claude subscription login.
- Select the Codex component if included with the installer. For a portable copy, verify an [official Windows Codex release](https://github.com/openai/codex/releases) before placing the native binary at `tools/codex.exe` beside the distributed `lite` directory. Keep optional tools outside your source/build tree. Only use a copy you control. Lite does not search PATH or reuse any other Codex sign-in.
- Choose **Subscriptions → Sign In With ChatGPT**. Enter the one-time code only on the linked OpenAI page. Return to Lite, select **Signed In · Find Models**, select a model and test it. Device sign-in must be allowed by your provider. If required CLI isolation or account status cannot be verified, the request stops. Use another connection only by selecting it explicitly.
- Each direct sign-in uses a separate CLI process, temporary home, empty working folder, ephemeral credentials and new ephemeral threads. File, shell and connector tools are disabled. Closing the session terminates the process and attempts to remove its own temporary files. A crash or file lock can leave temporary CLI files behind. The provider can process and retain data. Search requires URLs from structured web tool events. Those URLs do not certify full-page reading or factual accuracy.

## Phone Access

- Off by default. Sign in to your personal Tailscale account on both devices and use an existing HTTPS-enabled tailnet. On the unlocked computer, select **Connect My Phone → Check My Connection**. Review the account and device address before turning it on. Certificate transparency may disclose the machine DNS name. The local QR code contains the address only.
- Scan the code in Vaenyx on your phone. Request text or web search, compare the device and request number on both screens, then select, test and approve a route in Lite. Only your API key or a local text model can serve the phone. There is no desktop grant reuse or subscription forwarding.
- Lite checks the owner's current Tailscale identity and port availability before opening a foreground [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve) session on private HTTPS port 8443. It targets a separate loopback-only phone listener on port 3195. It never enables Funnel or resets existing configuration. A tagged or shared device, another owner, or missing proxy identity is rejected. Only one trusted Windows user should run local programs on this machine. Loopback headers cannot authenticate local processes.
- Use **Turn Off Phone Access** to end all phone grants and stop this listener. A normal Lite shutdown also ends the foreground route. If a forced shutdown interrupted cleanup, check Tailscale Serve status before restarting. Do not expose either Lite listener through another proxy.

## App Integration
Copy the client module and its relative dependency `packages/relay-client/protocol.mjs` into your own client build. Run in an HTTPS browser app or local development site on 127.0.0.1. Browser local network permission may be required. No cloud backend access. Only trusted apps on this computer should be used. The browser origin helps identify a website but is not proof of identity for native processes. Do not grant requests you did not initiate.

```js
import { requestLite } from "./lite/client.mjs";
const request = await requestLite("text_analysis"); // or "web_search"
showRequestNumber(request.id.slice(0, 8));
// Wait in this page. Optionally pass { signal } to cancel local polling.
// For manual polling use request.claim(), which returns null while pending.
const connection = await request.waitForApproval();
if (connection) {
  const answer = await connection.run("Summarise this public text.");
  display(answer.text);
}
```

No prompt history, business rules, credentials, tokens or settings are stored across processes. There is no database to back up. Restart the previous package to roll back. The API is intentionally a subset of Relay. Use the Lite helper for loopback access. Document reading, automatic updates and public hosting are not provided by this connector.

## UI
Local B2C connection settings use the VAEF App Foundation 1.1.0 presentation profile. The order is Assign AI followed by Connect AI with Vaenyx, API and Local Models. Approval assigns one tested route for one app and capability. No cross-app credentials or automatic paid backup. The dark theme follows Vaenyx. Pinned upstream SHA-256 hashes are listed below. The local views module adds an ESLint browser globals comment.

- foundation.css B868C05C9BE576150B2F29AB81AA5F4D29924DB86B3F483C66FA0BFD9A47E4A5
- interactions.css A7C48BB9C221B2E56BB1888A5CEEE65453AD9216DF629776DD873D48FF241E39
- views.mjs B33C7D5B8D5705E01B2164594223DDABC91608A8C701DD85845D8794E5009A8D
