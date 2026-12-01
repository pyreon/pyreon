#!/usr/bin/env bash
# release-crash-ios.sh — CRA-5, iOS half: a crash in a RELEASE build (-O, with
# its dSYM) is captured by useCrashReporter() on an iOS Simulator and
# symbolicates back to source file and line with `pyreon-native symbolicate`.
#
#   1. build the app in the Release configuration for the Simulator, with a
#      dSYM, and retain the dSYM the way the archive lane does (by version and
#      build number) — under build/release-crash/symbols, so it never replaces
#      the device archive's retained dSYM for the same version;
#   2. install it fresh and launch it with `-PyreonReleaseCrashProof`: once the
#      reporter has installed its NSException handler, Sources/ReleaseCrashLane.swift
#      raises on the main thread and the process dies;
#   3. read the report the reporter persisted from the app's data container
#      (Library/Application Support/pyreon-crash/last-crash.json);
#   4. symbolicate with the CLI and assert:
#        - the report is this crash, from this binary (its image UUID is the dSYM's);
#        - the RAW report carries no source locations (file:line only exists in
#          the dSYM), so the ReleaseCrashLane.swift:<line> frames below came from
#          atos and the dSYM.
#
# Needs a booted Simulator: PYREON_SIM_UDID. In CI the build goes into the
# shared workspace and derived data (PYREON_IOS_WS / PYREON_IOS_DD).
set -euo pipefail
cd "$(dirname "$0")/../ios"
REPO="$(cd ../../.. && pwd)"
UDID="${PYREON_SIM_UDID:?set PYREON_SIM_UDID to a booted Simulator}"
BUNDLE=com.pyreon.PyreonTodoMVC
OUT=build/release-crash
DD="${PYREON_IOS_DD:-build/DerivedData}"
fail() { echo "[release-crash-ios] FAIL: $*"; exit 1; }

command -v xcodegen >/dev/null || fail "xcodegen not installed"
bash ../scripts/build-ios.sh
xcodegen generate
rm -rf "$OUT" && mkdir -p "$OUT"

if [ -n "${PYREON_IOS_WS:-}" ]; then CONTAINER=(-workspace "$PYREON_IOS_WS"); else CONTAINER=(-project PyreonTodoMVC.xcodeproj); fi
set -o pipefail
xcodebuild build \
  "${CONTAINER[@]}" \
  -scheme PyreonTodoMVC \
  -configuration Release \
  -sdk iphonesimulator \
  -destination "platform=iOS Simulator,id=$UDID" \
  -derivedDataPath "$DD" \
  ONLY_ACTIVE_ARCH=YES \
  DEBUG_INFORMATION_FORMAT=dwarf-with-dsym \
  | tail -5

PRODUCTS="$DD/Build/Products/Release-iphonesimulator"
APP="$PRODUCTS/PyreonTodoMVC.app"
DSYM="$PRODUCTS/PyreonTodoMVC.app.dSYM"
test -x "$APP/PyreonTodoMVC" || fail "no Release executable at $APP"
test -d "$DSYM" || fail "the Release build produced no dSYM at $DSYM"

VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Info.plist")"
BUILD="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$APP/Info.plist")"
SYMBOLS="$OUT/symbols"
mkdir -p "$SYMBOLS/ios/$VERSION-$BUILD"
cp -R "$DSYM" "$SYMBOLS/ios/$VERSION-$BUILD/"

# The workflow's iPad lane shuts the iPhone Simulator down before this step runs
# (first CI run: `simctl install` -> "Unable to lookup in current state:
# Shutdown"). Boot it if needed, and shut down only a device this script booted.
if ! xcrun simctl list devices | grep -F "$UDID" | grep -q "(Booted)"; then
  echo "[release-crash-ios] booting Simulator $UDID"
  xcrun simctl bootstatus "$UDID" -b >/dev/null
  trap 'xcrun simctl shutdown "$UDID" >/dev/null 2>&1 || true' EXIT
fi

# A fresh install: no report from an earlier run can stand in for this crash.
xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
xcrun simctl uninstall "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
xcrun simctl install "$UDID" "$APP"
DATA="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)"
REPORT="$DATA/Library/Application Support/pyreon-crash/last-crash.json"
test ! -e "$REPORT" || fail "a fresh install already holds a crash report at $REPORT"

echo "[release-crash-ios] crashing the Release build ($VERSION-$BUILD)"
xcrun simctl launch "$UDID" "$BUNDLE" -PyreonReleaseCrashProof >/dev/null
running() { xcrun simctl spawn "$UDID" launchctl list 2>/dev/null | grep -q "UIKitApplication:$BUNDLE"; }
found=0
for _ in $(seq 1 60); do
  if [ -s "$REPORT" ] && ! running; then found=1; break; fi
  sleep 1
done
if [ "$found" != 1 ]; then
  running && echo "[release-crash-ios] the app is still running"
  fail "no crash report at $REPORT within 60 s"
fi
cp "$REPORT" "$OUT/report.json"

UUIDS="$(dwarfdump --uuid "$DSYM" | awk '{print $2}' | tr '\n' ' ')"
bun -e '
const r = JSON.parse(await Bun.file(process.argv[1]).text())
const want = process.argv[2].toUpperCase().split(/\s+/).filter(Boolean)
const problems = []
if (r.platform !== "ios") problems.push("platform is " + r.platform)
if (!String(r.message).includes("PyreonReleaseCrashProof: raised on purpose")) problems.push("message is " + JSON.stringify(r.message))
if (!r.image || !want.includes(String(r.image.uuid).toUpperCase())) problems.push("image UUID " + (r.image && r.image.uuid) + " is not one of the Release dSYM UUIDs " + want.join(", "))
if (!Array.isArray(r.addresses) || r.addresses.length === 0) problems.push("no raw return addresses")
if (/ReleaseCrashLane\.swift:\d+/.test(String(r.stack))) problems.push("the RAW stack already carries ReleaseCrashLane.swift:<line>, so the dSYM proves nothing")
if (problems.length) { console.error(problems.join("\n")); console.error(String(r.stack).split("\n").slice(0, 12).join("\n")); process.exit(1) }
console.log("[release-crash-ios] report from image " + r.image.uuid + " (" + r.image.arch + "), " + r.addresses.length + " addresses")
' "$OUT/report.json" "$UUIDS" || fail "the captured report is not this Release crash"

status=0
bun "$REPO/packages/native/cli/src/cli.ts" symbolicate "$OUT/report.json" --symbols="$SYMBOLS" \
  > "$OUT/symbolicated.txt" 2> "$OUT/symbolicate.err" || status=$?
if [ "$status" != 0 ]; then
  cat "$OUT/symbolicate.err"
  fail "pyreon-native symbolicate exited $status"
fi
if ! grep -Eq "raiseForTheReleaseCrashLane.*ReleaseCrashLane\.swift:[0-9]+" "$OUT/symbolicated.txt"; then
  head -30 "$OUT/symbolicated.txt"
  fail "the symbolicated stack does not resolve raiseForTheReleaseCrashLane to ReleaseCrashLane.swift:<line>"
fi
xcrun simctl uninstall "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
echo "[release-crash-ios] ok: a Release-build crash was captured and symbolicated:"
grep -m 3 "ReleaseCrashLane.swift" "$OUT/symbolicated.txt"
