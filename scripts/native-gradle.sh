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
# The retry window is 7.5 minutes (five attempts, waiting 30, 60, 120 and 240 s).
# Three attempts inside 75 s were not enough: the nightlies of 2026-12-13 and
# 2026-12-19 (runs 49159341162, 50479415410) failed all three on the same
# plugin marker, on a commit and a dependency cache that were green the day
# before.
#
# With an exact hit of the dependency store the workflow writes the init file
# `store-only.init.gradle.kts`, and every Gradle call of the job runs offline
# (native-device.yml, "Choose between the store alone and the network"). When a build then
# misses a module, or an SDK part that the Android plugin only installs online,
# this script removes that file and runs the build again with the network. That
# run is attempt 1; the rest of the job uses the network too.
#
# Each failed attempt also asks the three plugin repositories for the artifact
# Gradle named and prints the HTTP status of each (`repository probe`), because
# Gradle's message is the same for a 404, a 403, a 429 and a dead connection,
# and those two red nights left no way to tell which it was. The probe is a
# diagnostic: it never changes the exit code. PYREON_GRADLE_PROBE=0 turns it off.
#
# A build that succeeds must also be WARNING-FREE (#4946): every Kotlin
# compiler warning about a source file (`w: <path>.kt[s]:<line>:<col> <message>`:
# the app's build scripts, the Pyreon runtime sources every app compiles, the
# example's own Kotlin) fails the step, one `::error::` per warning. Fix the
# warning at its cause; an app that gates on a clean build otherwise inherits
# it. Excluded: the PMTC output in `com/pyreon/generated/` (the compiler emit's
# remaining warnings, tracked there), and any `w:` line WITHOUT a source
# location (a daemon fallback or an environment diagnostic), which is echoed
# as a `::warning::` and never fails the job.
#
# The check needs the compile to RUN, because a compile that does not run prints
# nothing. What holds:
# - Kotlin SOURCE warnings: CI restores no Gradle build outputs, so each app's
#   compile runs in every job. Under CI the step fails loudly if a Kotlin
#   compile task reports UP-TO-DATE or FROM-CACHE without having run in an
#   earlier attempt of this same invocation (a retry after a download failure
#   legitimately finds it up to date; the warnings from the attempt that ran
#   are kept and checked).
# - BUILD-SCRIPT warnings: the Kotlin DSL script cache (~/.gradle/caches/<ver>/
#   kotlin-dsl) is not restored across jobs, but it IS shared by the apps built
#   in one job, so a build script byte-identical to one an earlier app in the
#   same job compiled is not recompiled and does not reprint its warnings. The
#   first app that compiles it still reports them, so the job still fails; the
#   check is complete across jobs, not per app within a job.
#
# Escape hatch for the PR that bumps Kotlin or AGP (new deprecations land with
# the bump): PYREON_ALLOW_KOTLIN_WARNINGS=1 reports the warnings as
# `::warning::` and passes. Off by default; never set it in a workflow file.
# What the check does not see: `androidTest` Kotlin and release builds (not
# compiled through this script) and a freshly scaffolded app (no CI job builds
# one with Gradle). See .agents/guides/ci/README.md.
set -uo pipefail

max_attempts=5
backoff="${PYREON_GRADLE_RETRY_SLEEP:-30}"
# A plugin marker Gradle could not fetch is worded in lower case inside "Plugin [...] was not found": #5096's
# Android job failed on it in 13 s, twice, with no retry, while a main run on the same cache resolved it.
download_failure='Could not resolve all (artifacts|files|dependencies|task dependencies)|Could not (GET|HEAD|download) |Could not resolve [A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+:|could not resolve plugin artifact '"'"'[A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+:'
# What the Android plugin says offline when the runner lacks the platform or the build tools (online it installs them).
sdk_part_missing='Failed to find (target with hash string|Build Tools revision) '
generated_code='/com/pyreon/generated/'
# `w: file:///a/b/X.kt:12:3 message` / `w: /a/b/build.gradle.kts:83:17: message`
compiler_warning='^w: (file://)?/[^ ]+\.kts?:[0-9]+:[0-9]+:? '

coordinates='[A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+:[A-Za-z0-9_.+-]*[A-Za-z0-9_+-]'

# Print the HTTP status each plugin repository gives for the artifact's POM.
probe_repositories() {
  [ "${PYREON_GRADLE_PROBE:-1}" = "0" ] && return 0
  command -v curl > /dev/null 2>&1 || return 0
  local gav group artifact version path result name base code
  gav="$(grep -Eom1 "(Could not resolve |could not resolve plugin artifact ')${coordinates}" "$1" | grep -Eo "${coordinates}\$" || true)"
  [ -z "$gav" ] && return 0
  IFS=: read -r group artifact version <<< "$gav"
  path="$(printf '%s' "$group" | tr . /)/${artifact}/${version}/${artifact}-${version}.pom"
  result=""
  while IFS='|' read -r name base; do
    code="$(curl -sS -o /dev/null -m 15 -w '%{http_code}' "${base}/${path}" 2> /dev/null || true)"
    result="${result:+$result, }${name} ${code:-no answer}"
  done << 'REPOSITORIES'
Google|https://dl.google.com/dl/android/maven2
Maven Central|https://repo.maven.apache.org/maven2
Gradle Plugin Portal|https://plugins.gradle.org/m2
REPOSITORIES
  echo "::warning::gradle $2: repository probe for ${gav} (HTTP status of its .pom; 000 = no connection): ${result}"
}

store_only="${GRADLE_USER_HOME:-$HOME/.gradle}/init.d/store-only.init.gradle.kts"
log="$(mktemp)"
# Every attempt's output: a compile that ran (and its warnings) in attempt 1 is
# up to date in attempt 2, and must count for the whole invocation.
all="$(mktemp)"
trap 'rm -f "$log" "$all"' EXIT
attempt=1
while :; do
  gradle "$@" 2>&1 | tee "$log"
  rc=${PIPESTATUS[0]}
  cat "$log" >> "$all"
  if [ "$rc" -eq 0 ]; then
    # Up to date / from cache, and never run by any attempt of this invocation.
    stale=""
    while IFS= read -r task; do
      [ -z "$task" ] && continue
      grep -Eq "^> Task ${task}[[:space:]]*\$" "$all" || stale="${stale:+$stale; }> Task ${task} $(grep -Eom1 "^> Task ${task} (UP-TO-DATE|FROM-CACHE)" "$all" | awk '{print $4}')"
    done <<< "$(grep -Eo '^> Task :[^ ]*:compile[A-Za-z]*Kotlin (UP-TO-DATE|FROM-CACHE)' "$all" | awk '{print $3}' | sort -u)"
    if [ -n "$stale" ] && [ "${CI:-}" = "true" ]; then
      echo "::error::gradle $*: a Kotlin compile did not run (${stale}), so its warnings were never printed and the warning check (#4946) cannot see them. CI must not restore Gradle build outputs; remove that cache."
      exit 1
    fi
    while IFS= read -r line; do
      [ -n "$line" ] && echo "::warning::gradle $*: a w: line that is not a compiler warning about a source file (not failing the job): ${line#w: }"
    done <<< "$(grep -E '^w: ' "$all" | grep -Ev "$compiler_warning" | awk '!seen[$0]++' || true)"
    warnings="$(grep -E "$compiler_warning" "$all" | grep -Fv "$generated_code" | awk '!seen[$0]++' || true)"
    [ -z "$warnings" ] && exit 0
    count="$(printf '%s\n' "$warnings" | wc -l | tr -d ' ')"
    if [ "${PYREON_ALLOW_KOTLIN_WARNINGS:-}" = "1" ]; then
      while IFS= read -r line; do echo "::warning::Kotlin compiler warning: ${line#w: }"; done <<< "$warnings"
      echo "::warning::gradle $*: ${count} compiler warning(s) allowed by PYREON_ALLOW_KOTLIN_WARNINGS=1 (for a Kotlin/AGP bump only)."
      exit 0
    fi
    while IFS= read -r line; do echo "::error::Kotlin compiler warning: ${line#w: }"; done <<< "$warnings"
    echo "::error::gradle $*: the build succeeded with ${count} compiler warning(s); an app's build must be warning-free (#4946). Fix each at its cause."
    exit 1
  fi
  if [ -f "$store_only" ] && grep -Eq "$download_failure|$sdk_part_missing" "$log"; then
    cause="$(grep -Em1 "$download_failure|$sdk_part_missing" "$log" | sed 's/^[[:space:]>*]*//')"
    rm -f "$store_only"
    echo "::warning::gradle $*: something is missing offline (${cause}); Gradle modules: from the network for the rest of the job"
    continue
  fi
  if [ "$attempt" -lt "$max_attempts" ] && grep -Eq "$download_failure" "$log"; then
    cause="$(grep -Em1 "$download_failure" "$log" | sed 's/^[[:space:]>*]*//')"
    wait_s=$((backoff << (attempt - 1)))
    probe_repositories "$log" "$*"
    echo "::warning::gradle $*: dependency download failed on attempt ${attempt} of ${max_attempts} (${cause}); retrying in ${wait_s}s"
    sleep "$wait_s"
    attempt=$((attempt + 1))
    continue
  fi
  if [ "$attempt" -gt 1 ]; then
    grep -Eq "$download_failure" "$log" && probe_repositories "$log" "$*"
    echo "::error::gradle $*: still failing after ${attempt} attempt(s)"
  fi
  exit "$rc"
done
