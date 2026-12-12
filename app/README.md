# Vaenyx Mobile Companion

Scan the QR in Phone Access or type the same address. Check that the displayed host matches the computer. Full Vaenyx signs in through a system browser tab. Forget This Address clears the saved address. To sign out, also sign out on the host page.

For Lite, enable Connect My Phone on your personal tailnet, then scan the private address on port 8443. Choose text or search. Match the request number, test and approve on the computer, then check approval within one minute on the phone. No prompt is sent until you select Send. Approval and results stay in memory. Leaving the app clears them. The desktop can revoke access. Test a second device, expiry, revocation, app backgrounding and a disconnected host before release.

The privileged view runs packaged files only. A QR supplies one HTTPS Tailscale origin with no path, query, credentials or fragment. The read-only check requests `/v1/companion`. Only an HTTP 404 allows a fallback to `/health`, displayed as an unknown edition. A response describes reachability, not proof of the owner's identity. The phone stores the confirmed origin locally. It never needs model keys, an Owner password or remote code in the bridge. The host must already have Phone Access configured. A computer's loopback address will not work on another device.

## Build

Use Node 24 or newer and run these commands from `app/`.

- `npm ci --ignore-scripts` installs the separate mobile dependency lock. `npm test` checks URL restrictions, discovery and privacy defaults. `npm run licenses` refreshes the dependency inventory.
- `npm run sync:android` prepares the local bundle, stamps the version from the server configuration, and syncs plugins. Build with JDK 21 and Android SDK 37 using `gradlew.bat :app:bundleRelease` in `android/`. The release configuration has no signing key.
- On macOS, run `npm run sync:ios` to generate the Capacitor Swift package links and update plugin references. Open `ios/App/App.xcodeproj` in Xcode 26 or later. Select a valid team and provisioning profile only when preparing a signed build.
- With existing signing materials, set `VAENYX_IOS_BUNDLE_ID=app.vaef.vaenyx` and `VAENYX_IOS_TEAM_ID` to your team identifier. Run `node scripts/ios-archive.mjs` on that Mac to export and verify the signed IPA locally. Upload separately after device validation.
- The phone shows the four-part host source version. Apple's marketing version uses the first three numbers and its build is the revision plus one within that version. Android uses `major * 100000000 + minor * 1000000 + patch * 1000 + revision`. Always sync after a version change. Keep store submission separate from local builds.
- Set `VAENYX_ANDROID_SIGNING_FILE` to external Gradle properties for an upload build. Keep both the key and properties outside the checkout. Without this setting release builds are unsigned.

## Device Checks

- Test scanning and manual entry across a new install and a relaunch. Verify Core, Lite and a legacy host, a denied camera request, a malformed QR, missing connectivity, reconnect and forgetting while a check is pending.
- Confirm no scanner can silently open an address. Confirm the authentication page opens outside the bridge. Inspect final merged permissions and dependency notices on each platform. Review privacy disclosures and provide a separate review environment before store submission.
