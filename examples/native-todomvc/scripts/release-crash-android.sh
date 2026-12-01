#!/usr/bin/env bash
# release-crash-android.sh — CRA-5, Android half: a crash in the RELEASE build
# (R8-minified, release-signed: the artifact a user installs) is captured by
# useCrashReporter() on an emulator and symbolicates back to source names with
# `pyreon-native symbolicate`.
#
#   1. install the untouched release APK (app-release.apk from
#      `gradle assembleRelease`, whose R8 mapping the build retained under
#      symbols/android/<versionName>-<versionCode>/);
#   2. launch it with `pyreonReleaseCrashProof`: once the reporter has installed
#      its handler, src/main/kotlin/com/pyreon/ReleaseCrashLane.kt throws on the
#      main thread and the process dies;
#   3. launch it with `pyreonExportCrashReport`: the app copies the persisted
#      report to its external media dir (a release build is not debuggable, so
#      `run-as` cannot read it), and `adb pull` fetches it;
#   4. symbolicate with the CLI and assert:
#        - the report is this crash, from this build (message, R8 mapping id);
#        - the RAW stack is obfuscated (it does not name the throwing method),
#          so the readable names below came from retrace, not from the APK;
#        - the symbolicated stack names ReleaseCrashLane.throwForTheReleaseCrashLane.
#
# Run from anywhere with one emulator attached, after `gradle assembleRelease`
# and BEFORE `bundleRelease` (aab-smoke.sh), which retains its own mapping.
set -euo pipefail
cd "$(dirname "$0")/../android"
REPO="$(cd ../../.. && pwd)"

PKG=com.pyreon.PyreonTodoMVC
ACTIVITY="$PKG/com.pyreon.MainActivity"
APK=app/build/outputs/apk/release/app-release.apk
OUT=build/release-crash
REMOTE="/sdcard/Android/media/$PKG/pyreon-crash-storage.json"
fail() { echo "[release-crash-android] FAIL: $*"; exit 1; }

test -f "$APK" || fail "$APK missing — run 'gradle assembleRelease' first"
test -d symbols/android || fail "no retained mapping under android/symbols/android — the release build did not retain its R8 mapping"
rm -rf "$OUT" && mkdir -p "$OUT"

# A fresh install: no report from an earlier run can stand in for this crash.
adb uninstall "$PKG" >/dev/null 2>&1 || true
adb install "$APK" >/dev/null || fail "could not install $APK"
adb shell rm -f "$REMOTE" >/dev/null 2>&1 || true
adb logcat -c || true

echo "[release-crash-android] crashing the release build"
adb shell am start -W -n "$ACTIVITY" --ez pyreonReleaseCrashProof true >/dev/null
crashed=0
for _ in $(seq 1 60); do
  if adb logcat -d -b crash 2>/dev/null | grep -q "PyreonReleaseCrashProof"; then
    if [ -z "$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r')" ]; then crashed=1; break; fi
  fi
  sleep 1
done
if [ "$crashed" != 1 ]; then
  adb logcat -d -b crash | tail -40 || true
  fail "the release build did not die of PyreonReleaseCrashProof within 60 s"
fi
adb logcat -d -b crash > "$OUT/logcat-crash.txt" 2>&1 || true

echo "[release-crash-android] exporting the persisted report"
adb shell am start -W -n "$ACTIVITY" --ez pyreonExportCrashReport true >/dev/null
pulled=0
for _ in $(seq 1 30); do
  if adb pull "$REMOTE" "$OUT/storage.json" >/dev/null 2>&1; then pulled=1; break; fi
  sleep 1
done
[ "$pulled" = 1 ] || fail "the app exported no report to $REMOTE"
adb shell am force-stop "$PKG" || true

# The store is a string map; the report is the value under the reporter's key.
bun -e '
const store = JSON.parse(await Bun.file(process.argv[1]).text())
const raw = store["pyreon.crash.last"]
if (typeof raw !== "string" || raw === "") { console.error("no pyreon.crash.last in the exported store: " + JSON.stringify(Object.keys(store))); process.exit(1) }
await Bun.write(process.argv[2], raw)
' "$OUT/storage.json" "$OUT/report.json" || fail "the exported store holds no crash report"

# The report must be THIS crash from THIS build.
bun -e '
const r = JSON.parse(await Bun.file(process.argv[1]).text())
const problems = []
if (r.platform !== "android") problems.push("platform is " + r.platform)
if (!String(r.message).includes("PyreonReleaseCrashProof: thrown on purpose")) problems.push("message is " + JSON.stringify(r.message))
if (!r.build || !r.build.mappingId) problems.push("no R8 mapping id: the crashed build was not minified (build=" + JSON.stringify(r.build) + ")")
if (String(r.stack).includes("throwForTheReleaseCrashLane")) problems.push("the RAW stack already names throwForTheReleaseCrashLane: R8 did not obfuscate it, so retrace proves nothing")
if (problems.length) { console.error(problems.join("\n")); console.error(String(r.stack).split("\n").slice(0, 12).join("\n")); process.exit(1) }
console.log("[release-crash-android] report " + r.build.version + "-" + r.build.buildNumber + " mapping " + r.build.mappingId.slice(0, 12))
' "$OUT/report.json" || fail "the captured report is not this release crash"

# R8 retrace from the Android SDK command-line tools (newest install first).
RETRACE="$(command -v retrace || true)"
for sdk in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}"; do
  [ -n "$sdk" ] || continue
  for candidate in "$sdk/cmdline-tools/latest/bin/retrace" $(ls -d "$sdk"/cmdline-tools/*/bin/retrace 2>/dev/null | sort -rV); do
    if [ -x "$candidate" ]; then RETRACE="$candidate"; break 2; fi
  done
done
[ -n "$RETRACE" ] || fail "R8 retrace not found (install the Android SDK cmdline-tools)"

status=0
bun "$REPO/packages/native/cli/src/cli.ts" symbolicate "$OUT/report.json" --symbols=symbols --retrace="$RETRACE" \
  > "$OUT/symbolicated.txt" 2> "$OUT/symbolicate.err" || status=$?
if [ "$status" != 0 ]; then
  cat "$OUT/symbolicate.err"
  fail "pyreon-native symbolicate exited $status"
fi
if ! grep -q "ReleaseCrashLane" "$OUT/symbolicated.txt" || ! grep -q "throwForTheReleaseCrashLane" "$OUT/symbolicated.txt"; then
  head -30 "$OUT/symbolicated.txt"
  fail "the symbolicated stack does not name com.pyreon.ReleaseCrashLane.throwForTheReleaseCrashLane"
fi
echo "[release-crash-android] ok: a release-build crash was captured and symbolicated:"
grep -m 3 "ReleaseCrashLane" "$OUT/symbolicated.txt"
