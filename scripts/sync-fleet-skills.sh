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
# Tier 3: methodology + specialist depth (second sync wave, 2026-11-19).
# Methodology first: these are the ones the fleet actually opens mid-engagement.
# Specialist picks follow the same rule: web-reachable product families seen in
# real engagements, no machine-bound tooling references (the guard below checks).
TIER3=(
  engagement-flow hunting-methodology recon-methodology pentest-playbook
  web-pentest parallel-recon-triad mid-engagement-ir-detection protocol-reverse
  vuln-classes chain
  bugcrowd-reporting cors-credential-wordpress credential-attack cms-detection
  github-secret-hunting gitlab-public-recon enterprise-vpn-attack exchange-owa-attack
  flask-werkzeug-attack cloudflare-security-audit zimbra-attack vmware-vcenter-attack
  saml-sso-attack identity-federation email-security thick-client
)

SKILLS=("${TIER1[@]}" "${TIER2[@]}" "${TIER3[@]}")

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
  # Some skills in the methodology repo are themselves symlinks into other
  # local repos (e.g. reverse-skill). The console reads skills/ from a bind
  # mount, so a symlink here would dangle inside the container: dereference.
  cp -rL "$SRC/$s" "$DST/$s"
  # The console's loader requires YAML frontmatter with a non-empty
  # description (TestShippedSkillsParseCleanly enforces it). A few methodology
  # files are plain markdown; give them minimal frontmatter so they load.
  if ! head -1 "$DST/$s/SKILL.md" | grep -q '^---'; then
    tmp="$DST/$s/.SKILL.md.tmp"
    { printf -- '---\nname: %s\ndescription: %s\n---\n\n' "$s" "$s methodology skill (imported from the fleet methodology repo; see SKILL.md body)"
      cat "$DST/$s/SKILL.md"; } > "$tmp" && mv "$tmp" "$DST/$s/SKILL.md"
  else
    # Some imports carry a frontmatter name that differs from their directory
    # (reused templates). The loader warns on the mismatch at every startup;
    # rewrite the name to the synced directory name so the warning means what
    # it says.
    tmp="$DST/$s/.SKILL.md.tmp"
    sed -E '0,/^name: .*/s//name: '"$s"'/' "$DST/$s/SKILL.md" > "$tmp" && mv "$tmp" "$DST/$s/SKILL.md"
  fi
  # scrub machine-local paths so no internal filesystem details ship in the repo
  # (grep -rl exits 1 on zero matches — normal, not an error; the pipe would
  # kill the script under set -o pipefail, so no pipe here)
  local_files=$(grep -rl '/home/hanu' "$DST/$s" 2>/dev/null || true)
  if [ -n "$local_files" ]; then
    printf '%s\n' "$local_files" | while read -r f; do
      sed -i 's|/home/hanu/[^ )`]*||g' "$f"
    done
  fi
  synced=$((synced+1))
done

# write manifest atomically
printf '%s\n' "${SKILLS[@]}" > "$MANIFEST"
echo "synced=$synced skipped-existing=$skipped total-manifest=${#SKILLS[@]}"
