#!/usr/bin/env bash
# Sync curated offensive skills from the pentest-methodology repo into ARTEX.
# Manifest-driven: add/remove skill names in SKILLS array, re-run, restart container.
# Keeps the fork upstream-mergeable — nothing hardcoded outside this manifest.
set -euo pipefail

SRC=/media/hanu/HANU/pentest-methodology/skills
DST=/media/hanu/HANU/repos/ARTEX/skills
MANIFEST="$(dirname "$0")/synced-skills.list"

# Tier 1: hunt family + web/api recon (console's core job)
TIER1=(
  hunt-ssrf hunt-sqli hunt-xss hunt-cors hunt-idor hunt-auth-bypass
  hunt-oauth hunt-brute-force hunt-laravel hunt-mfa-bypass
  hunt-nosqli hunt-schema-enumeration hunt-source-leak hunt-springboot
  hunt-subdomain hunt-wordpress
  web2-recon web2-vuln-classes vhost-enumeration subdomain-enumeration
  staging-subdomain-hunt subdomain-takeover-hunt js-secrets-extraction
  source-leak-hunt visual-recon
  api-noauth-hunt api-security
  firebase-supabase-attack cache-attack cors-chain-automation cicd-security
  database-security jwt-attack s3-minio-content-type-xss xmlrpc-exploitation
  wordpress-plugin-hunt wp-mass-recon wp-plugin-cve-hunt
  wp-plugin-rest-auth-bypass wordpress-cors-xmlrpc-rce-chain
)
# Tier 2: strategic depth
TIER2=(
  attack-patterns-reference
  red-team-ops redteam-mindset threat-model-discipline opsec-discipline
  vulnerability-analysis security-arsenal hunt-mcp-security
)

SKILLS=("${TIER1[@]}" "${TIER2[@]}")

# reject machine-bound skills (defense against future manifest edits)
for s in "${SKILLS[@]}"; do
  src="$SRC/$s/SKILL.md"
  [ -f "$src" ] || { echo "MISSING: $s (not in $SRC)" >&2; exit 1; }
  if grep -qE 'naevis |engage |hexstrike|\.claude/|mcp__' "$src"; then
    echo "REFUSED: $s references machine-local tooling" >&2; exit 1
  fi
done

synced=0; skipped=0
for s in "${SKILLS[@]}"; do
  if [ -d "$DST/$s" ]; then
    # already bundled natively (not synced) — skip unless it's in the previous manifest
    if ! grep -qx "$s" "$MANIFEST" 2>/dev/null; then skipped=$((skipped+1)); continue; fi
  fi
  rm -rf "$DST/$s"
  cp -r "$SRC/$s" "$DST/$s"
  # scrub machine-local paths so no internal filesystem details ship in the repo
  grep -rl '/home/hanu' "$DST/$s" 2>/dev/null | while read -r f; do
    sed -i 's|/home/hanu/[^ )`]*||g' "$f"
  done
  synced=$((synced+1))
done

# write manifest atomically
printf '%s\n' "${SKILLS[@]}" > "$MANIFEST"
echo "synced=$synced skipped-existing=$skipped total-manifest=${#SKILLS[@]}"
