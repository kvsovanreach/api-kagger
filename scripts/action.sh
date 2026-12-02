#!/usr/bin/env bash
# Runs one kagger command for the GitHub Action (action.yml). Everything it needs arrives in
# KAGGER_* environment variables. Also runnable by hand:
#   KAGGER_COMMAND=lint KAGGER_SPEC=openapi.yaml bash scripts/action.sh
set -euo pipefail

root="${GITHUB_ACTION_PATH:-$(cd "$(dirname "$0")/.." && pwd)}"
kagger() { node "$root/bin/kagger.mjs" "$@"; }
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"

: "${KAGGER_COMMAND:?Set the command input: lint, diff, verify, build or filter.}"
: "${KAGGER_SPEC:?Set the spec input: the path or URL of the OpenAPI document.}"

# Extra options are split like a command line, without being evaluated.
extra=()
if [ -n "${KAGGER_ARGS:-}" ]; then read -r -a extra <<<"$KAGGER_ARGS"; fi

case "$KAGGER_COMMAND" in
  lint)
    kagger lint "$KAGGER_SPEC" --format github --fail-on "${KAGGER_FAIL_ON:-error}" "${extra[@]+"${extra[@]}"}"
    ;;
  diff)
    : "${KAGGER_PREVIOUS:?diff needs the previous input: the older version of the spec.}"
    status=0
    report="$(kagger diff "$KAGGER_PREVIOUS" "$KAGGER_SPEC" --format markdown "${extra[@]+"${extra[@]}"}")" || status=$?
    printf '%s\n' "$report"
    printf '%s\n' "$report" >>"$summary"
    exit "$status"
    ;;
  verify)
    server=()
    if [ -n "${KAGGER_SERVER:-}" ]; then server=(--server "$KAGGER_SERVER"); fi
    kagger verify "$KAGGER_SPEC" "${server[@]+"${server[@]}"}" "${extra[@]+"${extra[@]}"}"
    ;;
  build)
    kagger build "$KAGGER_SPEC" --out "${KAGGER_OUTPUT:-kagger-docs}" "${extra[@]+"${extra[@]}"}"
    ;;
  filter)
    kagger filter "$KAGGER_SPEC" "${extra[@]+"${extra[@]}"}"
    ;;
  *)
    echo "Unknown command \"$KAGGER_COMMAND\". Use lint, diff, verify, build or filter." >&2
    exit 2
    ;;
esac
