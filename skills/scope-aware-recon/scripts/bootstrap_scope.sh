#!/usr/bin/env bash
# bootstrap_scope.sh — pull bug bounty program scope → write scope.json
#
# Usage:
#   bootstrap_scope.sh <handle> [output_path] [engage_name]
#   bootstrap_scope.sh <handle> --from-json <file> [output_path] [engage_name]
#
# Mode 1 (default): prints instructions for pulling scope via the
#   bounty-platforms MCP (the MCP is only reachable inside a Claude Code
#   session, not from a shell). The operator/Claude runs
#   mcp__bounty-platforms__get_program(handle), saves the JSON, then
#   pipes it: bootstrap_scope.sh <handle> --from-json /tmp/prog.json
#
# Mode 2 (--from-json): reads a saved get_program() result and converts
#   it to the scope.json schema that scope_guard.py expects.
#
# Output: .engage/scope/scope.json (or custom path)
# Exit: 0 = success, 1 = error, 2 = scope empty/invalid

set -euo pipefail

SCOPE_GUARD="$HOME/.claude/skills/coding-mastery/scripts/_lib/scope_guard.py"
DEFAULT_OUT=".engage/scope/scope.json"

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# --- arg parsing ---
HANDLE=""
FROM_JSON=""
OUTPUT=""
ENGAGE_NAME=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --from-json) FROM_JSON="$2"; shift 2 ;;
    --engage)    ENGAGE_NAME="$2"; shift 2 ;;
    -o|--output) OUTPUT="$2"; shift 2 ;;
    -h|--help)
      sed -n '2,20p' "$0"
      exit 0
      ;;
    *)
      [[ -z "$HANDLE" ]] && HANDLE="$1" || die "unexpected arg: $1"
      shift
      ;;
  esac
done

[[ -n "$HANDLE" ]] || die "usage: bootstrap_scope.sh <handle> [--from-json <file>] [-o <path>] [--engage <name>]"
[[ -n "$OUTPUT" ]] || OUTPUT="$DEFAULT_OUT"
[[ -n "$ENGAGE_NAME" ]] || ENGAGE_NAME="${HANDLE}-$(date +%Y)"

# --- ensure scope_guard exists ---
[[ -f "$SCOPE_GUARD" ]] || die "scope_guard.py not found at $SCOPE_GUARD"

# --- mode 1: no JSON provided, print instructions ---
if [[ -z "$FROM_JSON" ]]; then
  cat <<EOF
# Scope bootstrap for: $HANDLE
#
# The bounty-platforms MCP is only reachable inside a Claude Code session.
# Run this to pull the program scope:
#
#   mcp__bounty-platforms__get_program(handle="$HANDLE")
#
# Save the JSON result to a file, then re-run:
#
#   $0 $HANDLE --from-json /tmp/${HANDLE}.json -o "$OUTPUT" --engage "$ENGAGE_NAME"
#
# Or, if you're running this from inside Claude Code, the skill can call the
# MCP directly and pipe the result.
EOF
  exit 0
fi

# --- mode 2: convert get_program() JSON → scope.json ---
[[ -f "$FROM_JSON" ]] || die "JSON file not found: $FROM_JSON"

# Extract scope arrays using jq
IN_SCOPE=$(jq -c '.scope // []' "$FROM_JSON" 2>/dev/null || echo '[]')
WILDCARD=$(jq -c '.wildcard // []' "$FROM_JSON" 2>/dev/null || echo '[]')
OUT_SCOPE=$(jq -c '.out_of_scope // []' "$FROM_JSON" 2>/dev/null || echo '[]')
PROGRAM_NAME=$(jq -r '.name // .handle // "unknown"' "$FROM_JSON" 2>/dev/null || echo "unknown")

# Merge scope + wildcard into in_scope (scope_guard handles *. wildcards)
MERGED=$(jq -c --argjson a "$IN_SCOPE" --argjson b "$WILDCARD" '$a + $b | unique' <<< 'null')

# Check for empty scope
SCOPE_COUNT=$(jq 'length' <<< "$MERGED")
if [[ "$SCOPE_COUNT" -eq 0 ]]; then
  die "scope is empty — refusing to write scope.json"
fi

# Write scope.json
mkdir -p "$(dirname "$OUTPUT")"
jq -n \
  --arg eng "$ENGAGE_NAME" \
  --argjson inscope "$MERGED" \
  --argjson outscope "$OUT_SCOPE" \
  '{
    engagement: $eng,
    in_scope: $inscope,
    out_of_scope: $outscope,
    max_cidr_hosts: 1024
  }' > "$OUTPUT"

echo "✓ scope.json written to $OUTPUT"
echo "  engagement:  $ENGAGE_NAME"
echo "  in_scope:    $SCOPE_COUNT entries"
echo "  out_of_scope: $(jq 'length' <<< "$OUT_SCOPE") entries"
echo ""
echo "Verify the scope before proceeding:"
echo "  cat $OUTPUT"
echo ""
echo "Test a target:"
echo "  python3 $SCOPE_GUARD check example.com --scope $OUTPUT"

# Validate by running scope_guard classify on each in-scope entry
echo ""
echo "Validating in_scope entries..."
VALID=0; INVALID=0
while IFS= read -r entry; do
  if python3 "$SCOPE_GUARD" classify "$entry" >/dev/null 2>&1; then
    VALID=$((VALID + 1))
  else
    echo "  ⚠ invalid: $entry"
    INVALID=$((INVALID + 1))
  fi
done < <(jq -r '.[]' <<< "$MERGED")
echo "  valid: $VALID, invalid: $INVALID"
[[ "$INVALID" -eq 0 ]] || echo "  (some entries may need manual fixes — scope_guard is strict)"
