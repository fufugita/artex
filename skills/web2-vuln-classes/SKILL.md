---
name: web2-vuln-classes
description: "Complete reference for 24 web2 vulnerability classes — IDOR (8 variants + 5 chain escalations), Broken Auth, XSS (stored/DOM/postMessage), SSRF (11 IP bypass techniques), Business Logic, Race Conditions, SQLi, OAuth/OIDC, File Upload, GraphQL, LLM/AI (ASI01-ASI10), API misconfig, ATO taxonomy (9 paths), SSTI, subdomain takeover, cloud/infra, HTTP smuggling, cache poisoning, MFA bypass (7 patterns), SAML, error disclosure, CSS injection, LFI→RCE, insecure deserialization. Use for any web application security assessment or bug bounty hunting."
source: shuvonsec/claude-bug-bounty (skills/web2-vuln-classes)
---

# Web2 Vulnerability Classes — Complete Reference

**Source:** [shuvonsec/claude-bug-bounty](https://github.com/shuvonsec/claude-bug-bounty) — `skills/web2-vuln-classes/SKILL.md`

## Quick Navigation

| # | Bug Class | Variants | Chain Potential |
|---|-----------|----------|-----------------|
| 1 | IDOR | 8 variants | 5 chain escalations |
| 2 | Broken Auth | Session mgmt, token handling | ATO |
| 3 | XSS | Stored, DOM, postMessage | ATO, data theft |
| 4 | SSRF | 11 IP bypass techniques | Cloud metadata, internal access |
| 5 | Business Logic | Price manipulation, workflow bypass | Financial loss |
| 6 | Race Conditions | TOCTOU, double-spend | Fund theft |
| 7 | SQLi | Union, blind, error-based | Full DB access |
| 8 | OAuth/OIDC | Token theft, redirect abuse | ATO |
| 9 | File Upload | Extension bypass, polyglot | RCE |
| 10 | GraphQL | IDOR, batching, auth bypass | Data exposure |
| 11 | LLM/AI | ASI01-ASI10 taxonomy | Data exfil, RCE |
| 12 | API Misconfig | Mass assignment, verbose errors | Privilege escalation |
| 13 | ATO | 9 attack paths | Account takeover |
| 14 | SSTI | Template injection | RCE |
| 15 | Subdomain Takeover | CNAME dangling | Domain hijack |
| 16 | Cloud/Infra | Metadata, IAM misconfig | Full cloud compromise |
| 17 | HTTP Smuggling | CL.TE, TE.CL | WAF bypass, cache poisoning |
| 18 | Cache Poisoning | Key injection, header pollution | XSS, redirect |
| 19 | MFA Bypass | 7 patterns | Auth bypass |
| 20 | SAML | Assertion forgery, XML signature bypass | ATO |
| 21 | Error Disclosure | Stack traces, verbose errors | Info leak |
| 22 | CSS Injection | Data exfil via CSS selectors | Credential theft |
| 23 | LFI→RCE | Log poisoning, wrapper abuse | Code execution |
| 24 | Insecure Deserialization | Object injection | RCE |

## Top 5 Most Profitable Classes (2024-2025)

1. **IDOR → ATO chain** — Average payout: $2,500-15,000
2. **SSRF → Cloud metadata** — Average payout: $5,000-25,000
3. **OAuth misconfiguration** — Average payout: $3,000-20,000
4. **Race condition (fund theft)** — Average payout: $5,000-50,000
5. **GraphQL auth bypass** — Average payout: $2,000-10,000

## SSRF IP Bypass Techniques (11)

1. Decimal IP: `http://2130706433` (= 127.0.0.1)
2. Octal IP: `http://0177.0.0.1`
3. Hex IP: `http://0x7f.0x0.0x0.0x1`
4. IPv6: `http://[::1]`
5. DNS rebinding: `http://localtest.me`
6. URL encoding: `http://%31%32%37%2e%30%2e%30%2e%31`
7. Double encoding: `http://%2531%2532%2537%252e%2530%252e%2530%252e%2531`
8. Cloud metadata endpoints: `http://169.254.169.254/latest/meta-data/`
9. Alternative cloud endpoints: `http://metadata.google.internal/`
10. Redirect bypass: `http://evil.com/redirect?to=http://127.0.0.1`
11. DNS alias: Use a domain that resolves to `127.0.0.1`

## LLM/AI Bug Classes (ASI01-ASI10)

| ID | Class | Description |
|----|-------|-------------|
| ASI01 | Prompt Injection | User input modifies system prompt behavior |
| ASI02 | Indirect Injection | Data source contains injection payload |
| ASI03 | Data Exfiltration | AI leaks sensitive data via response |
| ASI04 | Hallucination Exploit | Force AI to generate harmful content |
| ASI05 | Token Smuggling | Bypass token limits or context window |
| ASI06 | Model Extraction | Extract model parameters or training data |
| ASI07 | Denial of Service | Resource exhaustion via complex queries |
| ASI08 | Privilege Escalation | AI performs actions beyond authorized scope |
| ASI09 | Supply Chain | Compromised training data or model |
| ASI10 | Side Channel | Timing or error-based information leak |

## When to Use This Skill

- Looking up a specific vulnerability class and its attack vectors
- Planning a security assessment strategy
- Understanding chain escalation patterns
- Reference for SSRF bypass techniques
- Learning LLM/AI security testing taxonomy

## Full Reference

For complete details on all 24 classes, real-world examples, and advanced techniques, see:
`shuvonsec/claude-bug-bounty (skills/web2-vuln-classes)`
