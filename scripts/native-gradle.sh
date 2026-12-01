#!/usr/bin/env bash
# Run `gradle <args…>`, retrying ONLY a failed dependency download, and saying so.
#
#   bash scripts/native-gradle.sh assembleDebug --stacktrace
#
# The Android device lane resolves its plugins and libraries from Maven Central
# and Google on most runs: the `gradle-deps-*` Actions cache is written on main
# only, and it was gone 9.5 hours after the 2026-11-11 nightly saved it (the
# repo's cache budget evicts by last use). Run 43158195101 then failed in 12 s
# with "Could not resolve org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21" and
# reddened a required check on a network blip.
#
# A retry happens only when Gradle's own output names a resolution or download
# failure. A compile error, a failed task or a failed test exits at once with
# Gradle's exit code. Each retry prints a `::warning::` with the attempt number
# and the line that caused it, so a retried run is visibly a retried run.
#
# A build that succeeds must also be WARNING-FREE (#4946): every `w:` line the
# Kotlin compiler prints (the app's build scripts, the Pyreon runtime sources
# every app compiles, the example's own Kotlin) fails the step, one `::error::`
# per warning. Fix the warning at its cause; an app that gates on a clean build
# otherwise inherits it. The one exclusion is the PMTC output in
# `com/pyreon/generated/`, whose remaining warnings are the compiler's emit and
# are tracked there. Reliable here because CI never restores Gradle's build
# outputs or the Kotlin DSL script cache, so every compile runs and prints.
set -uo pipefail

max_attempts=3
backoff="${PYREON_GRADLE_RETRY_SLEEP:-20}"
download_failure='Could not resolve all (artifacts|files|dependencies|task dependencies)|Could not (GET|HEAD|download) |Could not resolve [A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+:'
generated_code='/com/pyreon/generated/'

log="$(mktemp)"
trap 'rm -f "$log"' EXIT
attempt=1
while :; do
  gradle "$@" 2>&1 | tee "$log"
  rc=${PIPESTATUS[0]}
  if [ "$rc" -eq 0 ]; then
    warnings="$(grep -E '^w: ' "$log" | grep -Fv "$generated_code" || true)"
    [ -z "$warnings" ] && exit 0
    while IFS= read -r line; do echo "::error::Kotlin compiler warning: ${line#w: }"; done <<< "$warnings"
    echo "::error::gradle $*: the build succeeded with $(printf '%s\n' "$warnings" | wc -l | tr -d ' ') compiler warning(s); an app's build must be warning-free (#4946). Fix each at its cause."
    exit 1
  fi
  if [ "$attempt" -lt "$max_attempts" ] && grep -Eq "$download_failure" "$log"; then
    cause="$(grep -Em1 "$download_failure" "$log" | sed 's/^[[:space:]>*]*//')"
    wait_s=$((attempt * backoff))
    echo "::warning::gradle $*: dependency download failed on attempt ${attempt} of ${max_attempts} (${cause}); retrying in ${wait_s}s"
    sleep "$wait_s"
    attempt=$((attempt + 1))
    continue
  fi
  if [ "$attempt" -gt 1 ]; then
    echo "::error::gradle $*: still failing after ${attempt} attempt(s)"
  fi
  exit "$rc"
done
