#!/usr/bin/env bash
# The device lanes' app → shard plan (.github/workflows/native-device.yml),
# for both platforms: iOS (`ios-shard`, macOS) and Android (`android-shard`,
# Linux with an emulator).
#
#   native-shards.sh <ios|android> plan
#        print the shards that have work, as a JSON array (`["a","b"]`), for
#        the platform's shard matrix; prints NOTHING when no app of that
#        platform is selected (the lane is skipped then).
#   native-shards.sh <ios|android> select <id>
#        print the lines for $GITHUB_ENV that narrow one shard to its apps:
#          ios:     `IOS_APPS=<apps|none>` and `IOS_SWIFT_UNIT=<true|false>`
#          android: `ANDROID_APPS=<apps|none>`
#
# Input: IOS_SELECTED / ANDROID_SELECTED, the run's selection for that
# platform (the `changes` job's `ios-apps` / `android-apps`): `all`, `none`,
# or space-separated app keys. EMPTY means `all`, so a decide that never
# produced a value cannot shrink the lane.
#
# The app → shard map is the `IOS_SHARDS:` line of the `ios-shard` job's env
# (`ANDROID_SHARDS:` of `android-shard` for Android). It is read from the
# workflow file, so the `changes` job (which plans the matrix) and each shard
# (which selects its apps) use the same line, and an edit to the map is an
# edit to the shard job's block, which selects that platform's lane.
#
# FAIL-CLOSED (exit 1 with a [Pyreon] error): an app listed in two shards,
# an app the workflow's steps select by that no shard owns, a selected app no
# shard owns, a selection that is set but names no app, a map that cannot be
# read or does not list exactly the shards a and b, and a plan with no shard
# while an app is selected. The step keys are
# `contains(format(' {0} ', env.IOS_APPS), ' <key> ')` (env.ANDROID_APPS for
# Android).
#
# iOS only: the Swift package unit tests run in ONE shard: b when b has
# selected apps, otherwise a. Android has no platform-wide test step.
#
# Portable to the bash 3.2 that macOS ships (no associative arrays, no case
# conversion expansions).
set -euo pipefail
# App names are data: never let an unquoted expansion glob (`.*`, `*`).
set -f

WORKFLOW="${WORKFLOW:-.github/workflows/native-device.yml}"
platform="${1:-}"
mode="${2:-}"

fail() {
  echo "::error::[Pyreon] $1" >&2
  exit 1
}

usage="usage: native-shards.sh <ios|android> plan | select <shard>"
case "$platform" in
  ios)
    label=iOS
    var=IOS
    job=ios-shard
    selection="${IOS_SELECTED:-all}"
    ;;
  android)
    label=Android
    var=ANDROID
    job=android-shard
    selection="${ANDROID_SELECTED:-all}"
    ;;
  *) fail "$usage" ;;
esac

line=$(grep -E "^ {6}${var}_SHARDS: '[^']+'$" "$WORKFLOW" || true)
[ "$(printf '%s\n' "$line" | grep -c .)" = 1 ] \
  || fail "expected exactly one ${var}_SHARDS line in the $job job of $WORKFLOW"
SHARD_MAP=$(printf '%s\n' "$line" | sed -E "s/^ {6}${var}_SHARDS: '([^']+)'$/\1/")

# The shards, in order. The workflow's matrix fallbacks (`'["a","b"]'`) and
# the Swift-unit rule below name exactly these; each map must too.
EXPECTED_SHARDS='a b'

# "app=shard" lines, one per app; shard names in map order. Lookups are
# exact string matches (awk), never a regex built from an app name.
map=''
names=''
owner() { printf '%s\n' "$map" | awk -F= -v a="$1" '$1 == a { print $2 }'; }
IFS=';' read -r -a shards <<< "$SHARD_MAP"
for entry in "${shards[@]}"; do
  name="${entry%%=*}"
  case " $names " in
    *" $name "*) fail "shard '$name' is listed twice in ${var}_SHARDS" ;;
  esac
  names="$names $name"
  for app in ${entry#*=}; do
    prev=$(owner "$app")
    [ -z "$prev" ] || fail "$label app '$app' is in shard $prev and shard $name; ${var}_SHARDS must list each app once"
    map="$map"$'\n'"$app=$name"
  done
done
names="${names# }"
[ "$names" = "$EXPECTED_SHARDS" ] \
  || fail "${var}_SHARDS lists shards '$names'; it must list exactly '$EXPECTED_SHARDS' (the matrix fallback and the Swift-unit rule name them)"

# Every app key the workflow's steps select by must have a shard.
keys=$(grep -oE "contains\(format\(' \{0\} ', env\.${var}_APPS\), ' [a-z0-9-]+ '\)" "$WORKFLOW" \
  | sed -E "s/.*, ' ([a-z0-9-]+) '\)/\1/" | sort -u)
[ -n "$keys" ] || fail "found no $label app conditions in $WORKFLOW; the shard check cannot run"
for app in $keys; do
  [ -n "$(owner "$app")" ] || fail "$label app '$app' has steps but no shard; add it to ${var}_SHARDS in $WORKFLOW"
done

case "$selection" in
  all) selected="$keys" ;;
  none) selected='' ;;
  *) selected="$selection" ;;
esac
# A selection that is set but names no app (whitespace only) is neither
# `all` nor `none`: fail rather than guess.
if [ "$selection" != none ] && [ -z "$(printf '%s' "$selected" | tr -d '[:space:]')" ]; then
  fail "the $label selection '$selection' names no app; expected all, none, or app keys"
fi
for app in $selected; do
  [ -n "$(owner "$app")" ] || fail "the run selected $label app '$app', which no shard owns; add it to ${var}_SHARDS in $WORKFLOW"
done

# The selected apps one shard owns, space-separated (empty when none).
apps_of() {
  local out='' app
  for app in $selected; do
    if [ "$(owner "$app")" = "$1" ]; then out="$out $app"; fi
  done
  printf '%s' "${out# }"
}

case "$mode" in
  plan)
    [ -n "$selected" ] || exit 0
    json=''
    for name in $names; do
      if [ -n "$(apps_of "$name")" ]; then json="$json,\"$name\""; fi
    done
    [ -n "$json" ] || fail "apps are selected ('$selected') but no shard has work; check ${var}_SHARDS in $WORKFLOW"
    echo "[${json#,}]"
    ;;
  select)
    shard="${3:-}"
    case " $names " in
      *" $shard "*) ;;
      *) fail "unknown $label shard '$shard' (shards: $names)" ;;
    esac
    mine=$(apps_of "$shard")
    echo "${var}_APPS=${mine:-none}"
    if [ "$platform" = ios ]; then
      unit=false
      if [ -n "$mine" ]; then
        if [ "$shard" = b ] || [ -z "$(apps_of b)" ]; then unit=true; fi
      fi
      echo "IOS_SWIFT_UNIT=$unit"
    fi
    ;;
  *)
    fail "$usage"
    ;;
esac
