---
name: scope-aware-recon
description: "Scope-aware bug bounty recon orchestrator. Takes a bug bounty program handle (e.g. 'shopify'), pulls structured scope from the bounty-platforms MCP, generates a scope.json, then runs the RECON→MAP→FIND phases with EVERY target pre-checked against scope before any packet is sent. Enforces authorization boundaries at two layers: (1) procedural — scope_guard.py check before each recon step, (2) hard gate — the egress-guard PreToolUse hook blocks recon tools against out-of-scope targets. Chains HexStrike MCP tools (subfinder, amass, httpx, nmap, nuclei, gobuster, ffuf), the offensive-osint arsenal, and the existing scope-discipline/action_guard infrastructure. Use when starting a bug bounty engagement that needs automated, scope-respecting reconnaissance."
version: 1.0.0
triggers:
  - scope-aware recon
  - scoped recon
  - bug bounty recon
  - bounty recon orchestration
  - scope-aware reconnaissance
  - authorized recon
  - program recon
  - engagement recon kickoff
---

# Scope-Aware Recon Orchestrator

## Overview

**Automated, scope-respecting reconnaissance for bug bounty engagements.** Takes a program
handle, pulls scope, generates `scope.json`, then runs recon with authorization enforcement
at every step — procedural (`scope_guard.py check`) AND hard-gate (PreToolUse hook).

**The Iron Law (inherited from `scope-discipline`): No target without authorization.**
This skill makes that enforcement automatic, not just procedural.

## Prerequisites

- `bounty-platforms` MCP connected (for `get_program` / `check_scope`)
- `HexStrike` MCP connected (for recon tools) — optional, can fall back to CLI
- `scope_guard.py` at `~/.claude/skills/coding-mastery/scripts/_lib/scope_guard.py`
- `action_guard.py` at `~/.claude/skills/coding-mastery/scripts/_lib/action_guard.py`
- `egress-guard.sh` hook extended with scope.json recon-tool gating (see scripts/)

## Workflow

### Phase 0 — Bootstrap scope (ONCE per engagement)

```bash
# Pull program scope from bounty-platforms MCP → write scope.json
~/.claude/skills/scope-aware-recon/scripts/bootstrap_scope.sh <handle> [.engage/scope/scope.json]
```

This calls `bounty-platforms.get_program(handle)`, maps the returned `scope` / `wildcard` /
`out_of_scope` arrays into the `scope.json` schema that `scope_guard.py` expects:

```json
{
  "engagement": "shopify-2026",
  "in_scope":     ["shopify.com", "*.shopify.com", "*.myshopify.com", "*.shopifyapps.com"],
  "out_of_scope": ["status.shopify.com", "help.shopify.com"],
  "max_cidr_hosts": 1024
}
```

**Verify the scope file before proceeding** — the operator is the authority on what's authorized.
The bootstrap writes what the platform reports; the operator confirms or edits.

### Phase 1 — RECON (scope-gated)

For each recon technique, **gate every target through scope_guard.py BEFORE touching it**:

```bash
# Subdomain enumeration — each result checked
subfinder -d shopify.com | while read sub; do
  if python3 ~/.claude/skills/coding-mastery/scripts/_lib/scope_guard.py check "$sub" \
     --scope .engage/scope/scope.json; then
    echo "$sub" >> .engage/recon/in-scope-subs.txt
  else
    echo "$sub" >> .engage/recon/out-of-scope-subs.txt
  fi
done
```

Tools (via HexStrike MCP or CLI), all scope-gated:
| Technique | Tool | Gate |
|---|---|---|
| Subdomain enum | subfinder, amass, gau, waybackurls | per-subdomain |
| DNS records | dnsenum, fierce | per-domain |
| Port scan | nmap, masscan, rustscan | per-host |
| HTTP probe | httpx | per-host |
| Dir brute | gobuster, ffuf, dirsearch, feroxbuster | per-host |
| Tech detect | httpx, wappalyzer | per-host |

### Phase 2 — MAP (prioritize in-scope surface)

Rank in-scope targets by:
- `offensive-osint` endpoint interest scoring rubric (0–100)
- Tech stack fingerprint → bug class mapping (from `vuln-classes`, `web2-vuln-classes`)
- Bounty range from program metadata (prioritize high-bounty bug classes)

Output: `.engage/recon/prioritized-targets.json`

### Phase 3 — FIND (scope + action gated)

| Bug class | Tool | Gate |
|---|---|---|
| CVE/known | nuclei, nikto | scope_guard + action_guard |
| SQLi | sqlmap | scope_guard + action_guard (mutating) |
| XSS | dalfox, xsser | scope_guard + action_guard |
| WordPress | wpscan | scope_guard + action_guard |
| CORS | cors-chain-automation skill | scope_guard |
| IDOR/Auth | hunt-idor, hunt-auth-bypass skills | scope_guard |

**Mutating/exploitative actions require `action_guard.py` approval** — even on in-scope targets.

### Phase 4 — REPORT

- Structure findings via `report-writing` / `redteam-report-template` skills
- Validate with `finding-discipline` / `exploitability-validate`
- Dry-run submit via `bounty-platforms.submit_report` (never auto-submits)

## Scope enforcement — two layers

### Layer 1: Procedural (in this skill)
Every recon step calls `scope_guard.py check <target> --scope <scope.json>` before touching a target. Out-of-scope → skip + log to `out-of-scope-subs.txt`.

### Layer 2: Hard gate (PreToolUse hook)
The extended `egress-guard.sh` hook blocks recon tools (nmap, subfinder, httpx, nuclei, etc.) when the target isn't in the current engagement's `scope.json`. This catches anything the procedural layer misses — even if a tool is called directly without the scope check.

**Defense in depth:** procedural gate + hard gate. Either alone is insufficient.

## Integration with existing skills

- `scope-discipline` — the authorization philosophy this implements
- `offensive-osint` — wordlists, dorks, probes, scoring rubric
- `osint-methodology` / `recon-methodology` — pipeline structure
- `bb-methodology` — 5-phase RECON→MAP→FIND→PROVE→REPORT
- `h1-bounty-suite` / `bug-bounty` — platform-specific patterns
- `hunt-*` suite — per-vulnerability hunting skills
- `finding-discipline` / `exploitability-validate` — finding quality
- `report-writing` — deliverable structure

## File layout

```
.engage/
├── scope/
│   └── scope.json                    # bootstrap_scope.sh output
├── recon/
│   ├── in-scope-subs.txt             # scope-gated subdomain results
│   ├── out-of-scope-subs.txt         # rejected (audit trail)
│   ├── prioritized-targets.json      # MAP phase output
│   └── findings/                     # FIND phase output
└── reports/                          # REPORT phase output
```

## Red flags — STOP

- Scope bootstrap failed or scope.json is empty → **do not proceed**
- A target isn't in scope.json → **do not touch it**, even if "obviously theirs"
- A redirect points out-of-scope → **stop, verify, do not follow**
- `scope_guard.py` returns exit 3 (out) → **halt that recon branch**
- The egress-guard hook blocks a tool → **do not bypass it**

## Operator authority

The operator is the authority on authorization. `scope.json` encodes what the operator has
declared as authorized. The guard enforces exactly that boundary — no more, no less. If the
operator edits `scope.json` to add/remove assets, enforcement updates immediately.
