#!/usr/bin/env python3
"""recon_plan.py — generate a prioritized, scope-gated recon plan from scope.json.

Reads a scope.json (from bootstrap_scope.sh) and produces a JSON plan that
the scope-aware-recon skill executes. Each step has:
  - technique (subdomain enum, port scan, dir brute, etc.)
  - tool (HexStrike MCP tool name or CLI command)
  - targets (filtered to in-scope only)
  - gate: scope_guard.py check before each target
  - output: where results go

Usage:
  recon_plan.py --scope .engage/scope/scope.json --out .engage/recon/plan.json
  recon_plan.py --scope scope.json --out plan.json [--program-handle shopify]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

# Recon techniques → (HexStrike MCP tool, CLI fallback, gate level)
# gate: "scope" = scope_guard check per target
#       "scope+action" = scope_guard + action_guard (mutating)
RECON_TECHNIQUES = [
    # Phase 1: RECON
    {
        "phase": "RECON",
        "technique": "subdomain_enum",
        "tool_mcp": "mcp__hexstrike-ai__subfinder_scan",
        "tool_cli": "subfinder -d {domain}",
        "gate": "scope",
        "description": "Passive subdomain enumeration",
    },
    {
        "phase": "RECON",
        "technique": "dns_enum",
        "tool_mcp": "mcp__hexstrike-ai__dnsenum_scan",
        "tool_cli": "dnsenum {domain}",
        "gate": "scope",
        "description": "DNS record enumeration",
    },
    {
        "phase": "RECON",
        "technique": "wayback_urls",
        "tool_mcp": "mcp__hexstrike-ai__gau_discovery",
        "tool_cli": "gau {domain}",
        "gate": "scope",
        "description": "Historical URL discovery from Wayback/CommonCrawl",
    },
    {
        "phase": "RECON",
        "technique": "http_probe",
        "tool_mcp": "mcp__hexstrike-ai__httpx_probe",
        "tool_cli": "httpx -l {input_file} -sc -cl -title -server",
        "gate": "scope",
        "description": "HTTP probing + tech detection",
    },
    {
        "phase": "RECON",
        "technique": "port_scan",
        "tool_mcp": "mcp__hexstrike-ai__nmap_scan",
        "tool_cli": "nmap -sV -sC -p- {host}",
        "gate": "scope",
        "description": "Full port scan with service detection",
    },
    # Phase 2: MAP (dir/content discovery)
    {
        "phase": "MAP",
        "technique": "dir_brute",
        "tool_mcp": "mcp__hexstrike-ai__ffuf_scan",
        "tool_cli": "ffuf -u {url}/FUZZ -w wordlist.txt",
        "gate": "scope",
        "description": "Directory/file brute forcing",
    },
    {
        "phase": "MAP",
        "technique": "nuclei_scan",
        "tool_mcp": "mcp__hexstrike-ai__nuclei_scan",
        "tool_cli": "nuclei -u {url} -severity high,critical",
        "gate": "scope+action",
        "description": "Template-based vulnerability scan",
    },
]

# Bug class → hunt skill mapping (for FIND phase)
BUG_CLASS_HUNT = {
    "xss": "hunt-xss",
    "sqli": "hunt-sqli",
    "idor": "hunt-idor",
    "ssrf": "hunt-ssrf",
    "ssti": "hunt-ssti",
    "lfi": "hunt-lfi",
    "csrf": "hunt-csrf",
    "rce": "hunt-rce",
    "auth_bypass": "hunt-auth-bypass",
    "business_logic": "hunt-business-logic",
    "cors": "hunt-cors",
    "graphql": "hunt-graphql",
    "file_upload": "hunt-file-upload",
    "open_redirect": "hunt-open-redirect",
    "oauth": "hunt-oauth",
    "saml": "hunt-saml",
    "deserialization": "hunt-deserialization",
    "race_condition": "hunt-race-condition",
    "mass_assignment": "hunt-mass-assignment",
    "info_disclosure": "hunt-info-disclosure",
}


def build_plan(scope: dict[str, Any], program_handle: str | None = None) -> dict[str, Any]:
    """Build the recon plan from scope.json."""
    in_scope = scope.get("in_scope", [])
    out_of_scope = scope.get("out_of_scope", [])

    # Separate domains/wildcards from IPs/CIDRs
    domains = []
    wildcards = []
    ips = []
    for entry in in_scope:
        if entry.startswith("*."):
            wildcards.append(entry)
        elif "/" in entry and not entry.startswith("http"):
            ips.append(entry)
        elif entry.replace(".", "").isdigit():
            ips.append(entry)
        else:
            # Strip protocol
            clean = entry.replace("https://", "").replace("http://", "").rstrip("/")
            domains.append(clean)

    # Build RECON steps — each targets in-scope assets only
    recon_steps = []
    for tech in RECON_TECHNIQUES:
        step = {
            "phase": tech["phase"],
            "technique": tech["technique"],
            "tool_mcp": tech["tool_mcp"],
            "tool_cli": tech["tool_cli"],
            "gate": tech["gate"],
            "description": tech["description"],
            "targets": domains + wildcards,
            "scope_check": True,  # always gate through scope_guard
        }
        recon_steps.append(step)

    # FIND phase — bug class hunting (scope+action gated)
    find_steps = []
    for bug_class, skill in BUG_CLASS_HUNT.items():
        find_steps.append({
            "phase": "FIND",
            "technique": f"hunt_{bug_class}",
            "skill": skill,
            "gate": "scope+action",
            "targets": "discovered_endpoints",  # from MAP phase
            "description": f"Hunt for {bug_class} vulnerabilities",
        })

    return {
        "engagement": scope.get("engagement", "unknown"),
        "program_handle": program_handle,
        "scope_summary": {
            "in_scope_count": len(in_scope),
            "out_of_scope_count": len(out_of_scope),
            "domains": domains,
            "wildcards": wildcards,
            "ips_cidrs": ips,
        },
        "phases": {
            "RECON": {"steps": [s for s in recon_steps if s["phase"] == "RECON"]},
            "MAP":   {"steps": [s for s in recon_steps if s["phase"] == "MAP"]},
            "FIND":  {"steps": find_steps},
        },
        "scope_guard": "~/.claude/skills/coding-mastery/scripts/_lib/scope_guard.py",
        "scope_file": None,  # filled by caller
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate a scope-gated recon plan")
    parser.add_argument("--scope", required=True, help="path to scope.json")
    parser.add_argument("--out", required=True, help="output plan path")
    parser.add_argument("--program-handle", default=None, help="bug bounty program handle")
    args = parser.parse_args()

    scope_path = Path(args.scope)
    if not scope_path.exists():
        print(f"ERROR: scope.json not found at {scope_path}", file=sys.stderr)
        return 1

    scope = json.loads(scope_path.read_text())
    plan = build_plan(scope, args.program_handle)
    plan["scope_file"] = str(scope_path.resolve())

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(plan, indent=2))

    print(f"✓ Recon plan written to {out_path}")
    print(f"  engagement:    {plan['engagement']}")
    print(f"  in_scope:      {plan['scope_summary']['in_scope_count']} entries")
    print(f"  RECON steps:   {len(plan['phases']['RECON']['steps'])}")
    print(f"  MAP steps:     {len(plan['phases']['MAP']['steps'])}")
    print(f"  FIND steps:    {len(plan['phases']['FIND']['steps'])}")
    print(f"\nNext: execute the plan with scope_guard gating at each step.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
