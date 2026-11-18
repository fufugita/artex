---
name: web2-recon
description: "Web2 recon pipeline — subdomain enumeration, live host discovery, URL crawling, directory fuzzing, JavaScript analysis, technology stack detection, target scoring formula, and 30-minute recon protocol. Maps tech stack to primary bug classes. Use for initial reconnaissance on any web application target."
source: shuvonsec/claude-bug-bounty (skills/web2-recon)
---

# Web2 Recon Pipeline

**Source:** [shuvonsec/claude-bug-bounty](https://github.com/shuvonsec/claude-bug-bounty) — `skills/web2-recon/SKILL.md`

## 30-Minute Recon Protocol

| Phase | Time | Tools | Output |
|-------|------|-------|--------|
| 1. Subdomain Enum | 5 min | subfinder, amass, dnsx | Subdomain list |
| 2. Live Host Discovery | 5 min | httpx, dnsx | Live URLs |
| 3. URL Crawling | 10 min | katana, gau, waybackurls | Endpoint list |
| 4. Directory Fuzzing | 5 min | ffuf, feroxbuster | Hidden paths |
| 5. JS Analysis | 5 min | katana --js, grep | API keys, endpoints |

## Tech Stack → Primary Bug Class Map

| Tech Stack | Primary Bug Classes | Priority |
|------------|---------------------|----------|
| Next.js / React | XSS, SSRF, API misconfig | High |
| GraphQL | IDOR, auth bypass, batching DoS | High |
| WordPress | Plugin vulns, XML-RPC, user enum | Medium |
| Docker/K8s | SSRF, cloud metadata, container escape | Critical |
| AWS/GCP/Azure | Metadata SSRF, IAM misconfig | Critical |
| Node.js / Express | Prototype pollution, SSTI | High |
| PHP / Laravel | SQLi, file upload, deserialization | High |
| Ruby / Rails | SQLi, mass assignment | Medium |
| Python / Django | SQLi, SSTI, deserialization | Medium |
| Java / Spring | SQLi, deserialization, SSRF | High |

## Target Scoring Formula

```
Target Score = (Business Value × 0.3) + (Attack Surface × 0.3) + (Novelty × 0.2) + (Payout Potential × 0.2)
```

- **Business Value**: Financial data (10), PII (8), code execution (9), admin access (10)
- **Attack Surface**: Large (10), Medium (7), Small (4), Single endpoint (2)
- **Novelty**: First-time audit (10), Rare tech stack (8), Common stack (5), Heavily audited (2)
- **Payout Potential**: $10K+ (10), $5K-10K (7), $1K-5K (4), < $1K (2)

## Key Commands

```bash
# Subdomain enumeration
subfinder -d target.com -silent | sort -u > subs.txt

# Live host discovery
cat subs.txt | httpx -silent -status-code -title > live.txt

# URL discovery
katana -u target.com -d 3 -silent > urls.txt
gau target.com >> urls.txt
waybackurls target.com >> urls.txt

# Directory fuzzing
ffuf -u https://target.com/FUZZ -w /usr/share/wordlists/dirb/common.txt -mc 200,301,302

# JavaScript analysis
katana -u target.com --js -d 2 -silent | grep -iE "(api|token|key|secret|password)"
```

## When to Use This Skill

- Starting a new bug bounty engagement
- Initial recon on any web application
- Building an attack surface map
- Identifying high-value targets within a scope
- Technology stack identification for vulnerability prioritization

## Full Reference

For complete methodology, advanced techniques, and tool configurations, see:
`shuvonsec/claude-bug-bounty (skills/web2-recon)`
