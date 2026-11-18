# naevis fork — operations notes

This is the **naevis** fork of ARTEX (upstream: Autumn-27/ARTEX, AGPL-3.0).
Branch `hanu-fork` carries all local changes; `main` tracks upstream for
pulls/rebases. UI is branded naevis; the login username remains `ARTEX`
(upstream server constant — renaming it means patching server/auth.go, left
deliberately untouched to minimize upstream drift).

## Deploy
```
cd /media/hanu/HANU/repos/ARTEX
docker compose build artex && docker compose up -d
```
Web: http://localhost:8787 (bind 127.0.0.1 only — reach remotely via SSH
tunnel). MITM proxy :8788 (traffic recording). Admin: user `ARTEX`, password
in `~/.config/naevis/artex.pass` (0600, machine-local).

## Theme
Default theme is **æ-CONSOLE** (`synk` preset, dark). Registered like any
other preset (System → Appearance). Tokens: `web/src/styles/presets/synk.css`.
Design law: `/media/hanu/HANU/vsprojects/artex-design/DESIGN-FULL.md`.

## LLM profiles (gateway-wired, no GPT)
| profile | model | role |
|---|---|---|
| naevis-planner | glm-5.3 | planner + unbound roles |
| naevis-worker-flash | claude-glm-5.3-flash | worker rotation slot A |
| naevis-worker-m3 | claude-minimax-m3 | worker rotation slot B |

All point at the fleet gateway (`oracle-worker...ts.net/v1`, master key).
**Rule: never add a GPT-tier profile to naevis tasks** (pentest guardrails —
GPT is removed from all pentest paths at the router).

## naevis bridge
`naevis task-start` / `naevis task-sync` (see naevis METHODOLOGY.md).
- Scope: `.naevis/scope.json` → ARTEX scope rules (kind-mapped) + STRICT
  SCOPE goal preamble + `target_gate: true` (approval gate on every task).
  Empty scope → refuse. Failed scope push → pause task + abort.
- Evidence: `task-sync` writes `evidence/<id>/artex-finding.md` with the
  finding's evidence text + SHA256SUMS; then `naevis receipt` + `finding-verify`
  gives computed verification as usual.
- Backup: `~/bin/artex-backup.sh` (pg_dump + keys → `~/backups/artex`,
  restic → hanu repo tagged `artex`, host `hanu-artex`). Timer
  `artex-backup.timer` daily 03:30, `Persistent=true` (sleep-safe).

## Security posture (verified)
- govulncheck: 0 vulnerabilities (klauspost/compress patched to 1.20.2)
- npm audit --omit=dev: 0 known runtime vulns (baseline-browser-mapping
  accepted: moderate, build-time only, transitive of next@16.4.6)
- Untrusted-output boundary ON (`ARTEX_UNTRUSTED_BOUNDARY=1`)
- Noise profile `quiet` (2 req/s per host, burst 4)
- Bind 127.0.0.1 only; secrets: jwt.key/secret.key in keys/ (root-owned,
  backed up via container)
- Auth: single-user JWT (7d), password bcrypt in settings table

## Upstream policy
- `git fetch` upstream → rebase `hanu-fork` onto `main` deliberately; expect
  conflicts in: web/src/config/app-config.ts, presets, login page, go.mod
  (compress bump).
- Never push the fork publicly with engagement data. The repo history is
  local-only; treat `repos/ARTEX` as local-first (same rule as engagement
  vaults).
