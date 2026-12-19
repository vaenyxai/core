#!/usr/bin/env bash
set -euo pipefail
[[ "$GITHUB_ACTIONS" == true && "$RUNNER_OS" == macOS ]]
root=$RUNNER_TEMP/SimulatorApp
output=$RUNNER_TEMP/screens
key=$RUNNER_TEMP/simulator-login
[[ ! -e "$root" && ! -e "$output" && ! -e "$key" ]]
mkdir "$output"
ditto app "$root"
(
  cd "$root"
  node test/ios/prepare.mjs
  plutil -insert NSAppTransportSecurity -json '{"NSAllowsLocalNetworking":true}' ios/App/App/Info.plist
  xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -configuration Debug \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath "$RUNNER_TEMP/sim" \
    CODE_SIGN_IDENTITY=- build
)
node app/test/ios/host.mjs "$key" &
host=$!
device=""
cleanup() {
  if [[ -n "$device" ]]; then xcrun simctl shutdown "$device" || true; fi
  kill "$host" 2>/dev/null || true
  rm -f "$key"
}
trap cleanup EXIT
for _ in {1..75}; do
  [[ -s "$key" ]] && break
  kill -0 "$host"
  sleep 1
done
[[ -s "$key" ]]
bundle=app.vaef.vaenyx
for family in iPhone iPad; do
  device=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
models = {"iPhone":["iPhone 17 Pro Max","iPhone 16 Pro Max","iPhone 17 Pro"],
          "iPad":["iPad Pro 13-inch (M5)","iPad Pro 13-inch (M4)"]}
devices = json.load(sys.stdin)["devices"]
for runtime in sorted(devices, reverse=True):
    if ".iOS-26-" not in runtime: continue
    for model in models[sys.argv[1]]:
        for d in devices[runtime]:
            if d["name"] == model and d["state"] == "Shutdown":
                print(d["udid"])
                sys.exit(0)
sys.exit("No supported iOS 26 simulator")
' "$family")
  echo "Booting $family"
  xcrun simctl boot "$device"
  xcrun simctl bootstatus "$device" -b
  xcrun simctl status_bar "$device" override --time 9:41 --batteryState charged --batteryLevel 100
  xcrun simctl install "$device" "$RUNNER_TEMP/sim/Build/Products/Debug-iphonesimulator/App.app"
  docs="$(xcrun simctl get_app_container "$device" "$bundle" data)/Documents"
  SIMCTL_CHILD_VAENYX_TEST_PASSWORD="$(cat "$key")" xcrun simctl launch "$device" "$bundle" -AppleLanguages '(en)' -AppleLocale en_AU
  for stage in lite home finished; do
    for _ in {1..120}; do
      if [[ -f "$docs/failed" ]]; then
        echo "Simulator stopped at $(cat "$docs/failed")"
        exit 1
      fi
      [[ -f "$docs/$stage" ]] && break
      sleep 1
    done
    [[ -f "$docs/$stage" ]] || { echo "Timed out before $stage"; exit 1; }
    if [[ "$stage" != finished ]]; then
      shot="$output/$family-$stage.png"
      xcrun simctl io "$device" screenshot "$shot"
      sips -g pixelWidth -g pixelHeight "$shot"
      touch "$docs/$stage.ack"
    fi
  done
  xcrun simctl shutdown "$device"
  device=""
  echo "$family passed Lite discovery, switching to Full and authenticated home."
done
