# Vaenyx Mobile Companion

Scan the QR in Phone Access or type the same address. Match it to the address on your computer before connecting. Full Vaenyx opens directly in the fullscreen workspace, using the computer's existing login. Tap the top-left computer name to open a native dropdown over the workspace. Pick a saved computer, **Add Computer** (accepts both App and Browser QR codes), or **Connection Settings**. The workspace never receives the list. Rename each Full computer in User Mode on that computer. The native picker reads only the active signed-in header and remembers its label for that address when switching. The next visit refreshes an offline entry. Use **Sign Out** to end the session before forgetting a computer. A signed-out or unreachable workspace also offers Connection Settings. The connection screen links to the Privacy Policy and Community account deletion instructions.

For Lite, enable Connect My Phone on your personal tailnet, then scan the private address on port 8443. Choose text or search. Match the request number, test and approve on the computer, then check approval within one minute on the phone. No prompt is sent until you select Send. Approval and results stay in memory. Leaving the app clears them. The desktop can revoke access. Test a second device, expiry, revocation, app backgrounding and a disconnected host before release.

The Capacitor view runs packaged files. Full Vaenyx opens the confirmed HTTPS origin in a separate native web view without a Capacitor bridge. The workspace uses the host's own password form and cookies. External HTTPS links explicitly tapped by the user can open in the system browser. A QR supplies one HTTPS Tailscale origin with no path, query, credentials or fragment. The read-only check requests `/v1/companion` and falls back to `/health` only on HTTP 404. The phone stores the confirmed origin. Enable Phone Access on the computer before pairing.

Phone updates are checked independently of the host version. On Google Play, **Update** begins the optional background download and **Install And Restart** completes it. On a public App Store build, **Update** opens the app's product page. TestFlight provides beta notifications and optional automatic updates. The version menu has a manual store entry. **Later** hides the same prompt for up to one day.

Open **⋯** on a Lite result or a Core workspace reply and choose **Report Reply**.
Reports go to the operator's service with the selected category and any text the
user typed in the form.

## Build

Use Node 24 or newer and run these commands from `app/`.

- `npm ci --ignore-scripts` installs the separate mobile dependency lock. `npm test` checks URL restrictions, discovery and privacy defaults. `npm run licenses` refreshes the dependency inventory.
- `npm run sync:android` prepares the local bundle, stamps the version from the server configuration, and syncs plugins. Build with JDK 21 and Android SDK 37 using `gradlew.bat :app:bundleRelease` in `android/`. The release configuration has no signing key.
- On macOS, run `npm run sync:ios` to generate the Capacitor Swift package links and update plugin references. Open `ios/App/App.xcodeproj` in Xcode 26 or later. Select a valid team and provisioning profile only when preparing a signed build.
- With existing signing materials, set `VAENYX_IOS_BUNDLE_ID=app.vaef.vaenyx` and `VAENYX_IOS_TEAM_ID` to your team identifier. Run `node scripts/ios-archive.mjs` on that Mac to export and verify the signed IPA locally. Upload separately after device validation.
- Open **App Info** on the connection screen for the phone build and update options. Check Settings inside Full for the host version. Apple's marketing version uses the first three numbers and its build is the revision plus one within that version. Android uses `major * 100000000 + minor * 1000000 + patch * 1000 + revision`. Always sync after a version change. Keep store submission separate from local builds.
- Set `VAENYX_ANDROID_SIGNING_FILE` to external Gradle properties for an upload build. Keep both the key and properties outside the checkout. Without this setting release builds are unsigned.

## Device Checks

- Test scanning and manual entry across a new install and a relaunch. In **Switch Computer**, pair two Full computers, then add Lite alongside Core, switch both ways, restart and forget just one address. Verify migration from a single saved computer, a legacy host, a denied camera request, a malformed QR, missing connectivity, reconnect and forgetting while a check is pending.
- Confirm the scanner requires confirmation before a first connection. Check automatic launch on a saved computer, resumption from the Android launcher, the workspace menu, and opening Connection Settings without immediately reopening the workspace. Verify an expired session, keyboard, attachments and the offline Retry path. Confirm origin checks and the separation from the Capacitor bridge.
- On Android, install an update-capable build from Google Play with a tester account, then make a higher build available to that account. Test Later, cancel, download, background and return, restart and the version after restart. Use a test account and the same signing key for both builds. On iOS verify the production storefront and TestFlight independently. Check that missing store data and offline mode keep the workspace usable.
