#!/usr/bin/env bash
set -euo pipefail
[[ "$GITHUB_ACTIONS" == true && "$RUNNER_OS" == macOS ]]
root=$RUNNER_TEMP/SimulatorApp
output=$RUNNER_TEMP/screens
if [[ "$1" == build ]]; then
  [[ ! -e "$root" && ! -e "$output" ]]
  mkdir "$output"
  ditto app "$root"
  cd "$root"
  node test/ios/prepare.mjs
  plutil -insert NSAppTransportSecurity -json '{"NSAllowsLocalNetworking":true}' ios/App/App/Info.plist
  xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -configuration Debug \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath "$RUNNER_TEMP/sim" \
    ONLY_ACTIVE_ARCH=YES ARCHS=arm64 CODE_SIGN_IDENTITY=- build
  exit 0
fi
family=$1
[[ "$family" == iPhone || "$family" == iPad ]]
key=$RUNNER_TEMP/simulator-login-$family
[[ ! -e "$key" && -d "$output" ]]
sim() {
  python3 -c '
import subprocess,sys
try:
    sys.exit(subprocess.run(["xcrun", "simctl", *sys.argv[1:]], timeout=560 if sys.argv[1] == "bootstatus" else 240).returncode)
except subprocess.TimeoutExpired:
    sys.exit("Simulator timeout at " + sys.argv[1])' "$@"
}
node app/test/ios/host.mjs "$key" &
host=$!
device=""
cleanup() {
  if [[ -n "$device" ]]; then sim shutdown "$device" || true; fi
  kill "$host" 2>/dev/null || true
  wait "$host" 2>/dev/null || true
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
device=$(sim list devices available -j | python3 -c '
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
sim boot "$device"
sim bootstatus "$device" -b >/dev/null
echo 'Simulator booted'

sim install "$device" "$RUNNER_TEMP/sim/Build/Products/Debug-iphonesimulator/App.app"
docs="$(sim get_app_container "$device" "$bundle" data)/Documents"
SIMCTL_CHILD_VAENYX_TEST_PASSWORD="$(cat "$key")" sim launch "$device" "$bundle" -AppleLanguages '(en)' -AppleLocale en_AU
for stage in lite home computers finished; do
  echo "Waiting for $family $stage"
  for _ in {1..210}; do
    if [[ "$stage" == lite && -f "$docs/lite-failed" ]]; then
      echo "Lite discovery failed at $(cat "$docs/lite-failed")"
      continue 2
    fi
    if [[ -f "$docs/failed" ]]; then
      echo "Simulator stopped at $(cat "$docs/failed")"
      exit 1
    fi
    [[ -f "$docs/$stage" ]] && break
    sleep 1
  done
  [[ -f "$docs/$stage" ]] || { echo "Timed out before $stage"; exit 1; }
  if [[ "$stage" != finished ]]; then
    if [[ -f "$docs/connection-failed" ]]; then
      echo "Direct workspace only. No store screenshot."
      touch "$docs/$stage.ack"
      continue
    fi
    shot="$output/$family-$stage.png"
    pending="$RUNNER_TEMP/$family-$stage.pending.png"
    sim io "$device" screenshot "$pending"
    [[ ! -e "$docs/failed" && -s "$pending" ]]
    sips -g pixelWidth -g pixelHeight "$pending"
    mv "$pending" "$shot"
    touch "$docs/$stage.ack"
  fi
done
if [[ -f "$docs/retried" ]]; then echo "$family used the Retry button"; fi
sim shutdown "$device"
device=""
echo "$family passed Lite discovery, switching to Full and returning to a saved computer via the native dropdown."
