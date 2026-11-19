---
name: credential-attack
description: "Password spray methodology for bug bounty — when to do it vs web-vuln hunting, the wordlist-gen + breach-check + osint-employees + spray pipeline, mode selection (http-form / oauth / o365 / okta), rate-limit + lockout tactics, BBP legal guardrails, success detection, and the spray → authenticated /hunt chain pattern. Use for credential-based attack testing in authorized bug bounty programs."
source: 
---

# Credential Attack / Password Spray Methodology

**Source:** [shuvonsec/claude-bug-bounty](https://github.com/shuvonsec/claude-bug-bounty) — `skills/credential-attack/SKILL.md`

## 4-Stage Pipeline

```
wordlist-gen → breach-check → osint-employees → spray
     ↓              ↓               ↓              ↓
  Company-      Check for       Gather          Controlled
  specific      existing        employee        password
  passwords     compromises     names/emails    attempts
```

### Stage 1: Wordlist Generation
```bash
# Company-specific wordlist
# Use company name, products, slogans, locations
# Pattern: {Company}{Year}! , {Company}{Location}!, etc.
```

### Stage 2: Breach Check
```bash
# Check if company emails appear in known breaches
# Use HaveIBeenPwned API or similar
# Focus on recent breaches (last 12 months)
```

### Stage 3: OSINT Employees
```bash
# Gather employee names and email formats
# LinkedIn, company website, Hunter.io
# Identify naming convention: first.last, firstlast, etc.
```

### Stage 4: Controlled Spray
```bash
# Rate-limited authentication attempts
# Monitor for lockouts, MFA prompts, different responses
# Log everything for analysis
```

## Mode Selection

| Mode | Use Case | Tool |
|------|----------|------|
| http-form | Standard web login | hydra / custom script |
| oauth | OAuth/OIDC flows | Manual + Burp |
| o365 | Microsoft 365 | MSOLSpray / o365spray |
| okta | Okta SSO | okta-passspray |

## Rate-Limit & Lockout Tactics

- **Slow spray**: 1 attempt per 10 minutes per account
- **Distributed**: Rotate source IPs (VPN/proxy)
- **Smart timing**: Spray during business hours (less suspicious)
- **Lockout detection**: Monitor for 403/429 responses, account lock notifications

## BBP Legal Guardrails

- ✅ Only test accounts you own or are explicitly authorized to test
- ✅ Stay within program scope and rules
- ✅ Document all attempts for audit trail
- ❌ Never spray production user accounts without explicit permission
- ❌ Never attempt to bypass account lockout mechanisms in production
- ❌ Never use breached credentials against live systems

## Success Detection

- Different response length/body on successful auth
- Redirect to dashboard/admin panel
- Session cookie issuance
- MFA bypass (if MFA not enforced)

## Spray → Authenticated Chain

```
Credential spray → Successful login → Authenticated /hunt
                                      ↓
                              Explore admin panels
                              Access internal APIs
                              Find IDOR/privilege escalation
                              Document impact
```

## When to Use This Skill

- Testing authentication mechanisms in scope
- Assessing password policy strength
- Checking for credential stuffing resilience
- Validating MFA enforcement
- Post-exploitation authenticated testing

## Full Reference

For complete pipeline details, tool configurations, and advanced techniques, see:
``
