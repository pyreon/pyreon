#!/usr/bin/env bash
# The iOS lane's app → shard plan (.github/workflows/native-device.yml).
#
#   ios-shards.sh plan          print the shards that have work, as a JSON
#                               array (`["a","b"]`), for the `ios-shard`
#                               matrix; prints NOTHING when no iOS app is
#                               selected (the lane is skipped then).
#   ios-shards.sh select <id>   print `IOS_APPS=<apps|none>` and
#                               `IOS_SWIFT_UNIT=<true|false>` for one shard,
#                               for $GITHUB_ENV.
#
# Input: IOS_SELECTED, the run's iOS selection (the `changes` job's
# `ios-apps`): `all`, `none`, or space-separated app keys. EMPTY means `all`,
# so a decide that never produced a value cannot shrink the lane.
#
# The app → shard map is the `IOS_SHARDS:` line of the `ios-shard` job's
# env. It is read from the workflow file, so the `changes` job (which plans
# the matrix) and each shard (which selects its apps) use the same line, and
# an edit to the map is an edit to the `ios-shard` block, which selects the
# iOS lane.
#
# FAIL-CLOSED (exit 1 with a [Pyreon] error): an app listed in two shards,
# an app the workflow's steps select by that no shard owns, a selected app no
# shard owns, a map that cannot be read, and a plan with no shard while an
# app is selected.
#
# The Swift package unit tests run in ONE shard: b when b has selected apps,
# otherwise a.
#
# Portable to the bash 3.2 that macOS ships (no associative arrays).
set -euo pipefail
# App names are data: never let an unquoted expansion glob (`.*`, `*`).
set -f

WORKFLOW="${WORKFLOW:-.github/workflows/native-device.yml}"
mode="${1:-}"

fail() {
  echo "::error::[Pyreon] $1" >&2
  exit 1
}

line=$(grep -E "^ {6}IOS_SHARDS: '[^']+'$" "$WORKFLOW" || true)
[ "$(printf '%s\n' "$line" | grep -c .)" = 1 ] \
  || fail "expected exactly one IOS_SHARDS line in the ios-shard job of $WORKFLOW"
IOS_SHARDS=$(printf '%s\n' "$line" | sed -E "s/^ {6}IOS_SHARDS: '([^']+)'$/\1/")

# The shards, in order. The workflow's matrix fallback (`'["a","b"]'`) and
# the Swift-unit rule below name exactly these; the map must too.
EXPECTED_SHARDS='a b'

# "app=shard" lines, one per app; shard names in map order. Lookups are
# exact string matches (awk), never a regex built from an app name.
map=''
names=''
owner() { printf '%s\n' "$map" | awk -F= -v a="$1" '$1 == a { print $2 }'; }
IFS=';' read -r -a shards <<< "$IOS_SHARDS"
for entry in "${shards[@]}"; do
  name="${entry%%=*}"
  case " $names " in
    *" $name "*) fail "shard '$name' is listed twice in IOS_SHARDS" ;;
  esac
  names="$names $name"
  for app in ${entry#*=}; do
    prev=$(owner "$app")
    [ -z "$prev" ] || fail "iOS app '$app' is in shard $prev and shard $name; IOS_SHARDS must list each app once"
    map="$map"$'\n'"$app=$name"
  done
done
names="${names# }"
[ "$names" = "$EXPECTED_SHARDS" ] \
  || fail "IOS_SHARDS lists shards '$names'; it must list exactly '$EXPECTED_SHARDS' (the matrix fallback and the Swift-unit rule name them)"

# Every app key the workflow's steps select by must have a shard.
keys=$(grep -oE "contains\(format\(' \{0\} ', env\.IOS_APPS\), ' [a-z0-9-]+ '\)" "$WORKFLOW" \
  | sed -E "s/.*, ' ([a-z0-9-]+) '\)/\1/" | sort -u)
[ -n "$keys" ] || fail "found no iOS app conditions in $WORKFLOW; the shard check cannot run"
for app in $keys; do
  [ -n "$(owner "$app")" ] || fail "iOS app '$app' has steps but no shard; add it to IOS_SHARDS in $WORKFLOW"
done

case "${IOS_SELECTED:-all}" in
  all) selected="$keys" ;;
  none) selected='' ;;
  *) selected="$IOS_SELECTED" ;;
esac
# A selection that is set but names no app (whitespace only) is neither
# `all` nor `none`: fail rather than guess.
if [ "${IOS_SELECTED:-all}" != none ] && [ -z "$(printf '%s' "$selected" | tr -d '[:space:]')" ]; then
  fail "the iOS selection '${IOS_SELECTED}' names no app; expected all, none, or app keys"
fi
for app in $selected; do
  [ -n "$(owner "$app")" ] || fail "the run selected iOS app '$app', which no shard owns; add it to IOS_SHARDS in $WORKFLOW"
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
    [ -n "$json" ] || fail "apps are selected ('$selected') but no shard has work; check IOS_SHARDS in $WORKFLOW"
    echo "[${json#,}]"
    ;;
  select)
    shard="${2:-}"
    case " $names " in
      *" $shard "*) ;;
      *) fail "unknown iOS shard '$shard' (shards: $names)" ;;
    esac
    mine=$(apps_of "$shard")
    unit=false
    if [ -n "$mine" ]; then
      if [ "$shard" = b ] || [ -z "$(apps_of b)" ]; then unit=true; fi
    fi
    echo "IOS_APPS=${mine:-none}"
    echo "IOS_SWIFT_UNIT=$unit"
    ;;
  *)
    fail "usage: ios-shards.sh plan | select <shard>"
    ;;
esac
