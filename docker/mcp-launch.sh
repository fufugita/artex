#!/bin/sh
# Launcher for the stdio MCP servers ARTEX runs inside the container (System -> MCP).
#
# Chromium takes its trust from the NSS store, not from SSL_CERT_FILE, so a browser
# one of these servers starts would reject the certificates the recording proxy
# (:8788) signs. This imports the proxy's MITM CA into root's NSS store first, and
# again whenever the CA changes. The proxy itself comes from HTTP(S)_PROXY on each
# server's MCP entry; Chromium on Linux with no desktop session reads those.
#
# MCP_XVFB=1 runs the server under a virtual X display, for servers whose browsers
# start headed by default (stealth-browser-mcp).
#
# Nothing may reach stdout before exec: it carries the MCP protocol.
ca="${ARTEX_MITM_CA:-/app/data/traffic/_ca/mitmproxy-ca-cert.pem}"
db="${HOME:-/root}/.pki/nssdb"
if [ -f "$ca" ] && command -v certutil >/dev/null 2>&1; then
  mkdir -p "$db"
  # Several MCP servers launch at once, so every certutil call below is a race
  # against its siblings on one shared NSS directory. Serialise them on a lock:
  # `certutil -N` run against a database another process is still creating spins
  # forever at 100% CPU instead of failing, which blocks the MCP server that
  # started it and, through it, the worker that called the tool. The timeout is
  # the second line of defence: a certutil that wedges must not wedge the agent.
  lock="$db/.artex-lock"
  (
    attempts=0
    while ! mkdir "$lock" 2>/dev/null; do
      attempts=$((attempts + 1))
      # a stale lock from a killed process must not block forever
      if [ "$attempts" -ge 100 ]; then rmdir "$lock" 2>/dev/null; attempts=0; fi
      sleep 0.1
    done
    trap 'rmdir "$lock" 2>/dev/null' EXIT INT TERM

    # `-N` on an existing database loops: only create when cert9.db is absent,
    # and bound it so a half-written DB cannot hang the launcher.
    if [ ! -f "$db/cert9.db" ]; then
      timeout 30 certutil -d "sql:$db" -N --empty-password >/dev/null 2>&1 || {
        # a wedged create leaves a partial DB behind; remove it so the next
        # launcher can start clean rather than loop on the wreckage.
        rm -f "$db/cert9.db" "$db/key4.db" "$db/pkcs11.txt" 2>/dev/null
        exit 0
      }
    fi
    have="$(timeout 15 certutil -d "sql:$db" -L -n artex-mitm -a 2>/dev/null | tr -d '\r\n ')"
    want="$(sed -n '/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/p' "$ca" | tr -d '\r\n ')"
    if [ "$have" != "$want" ]; then
      timeout 15 certutil -d "sql:$db" -D -n artex-mitm >/dev/null 2>&1
      timeout 15 certutil -d "sql:$db" -A -n artex-mitm -t "C,," -i "$ca" >/dev/null 2>&1
    fi
  )
fi
if [ "${MCP_XVFB:-0}" = "1" ] && command -v xvfb-run >/dev/null 2>&1; then
  exec xvfb-run -a -s "-screen 0 1920x1080x24 -nolisten tcp" "$@"
fi
exec "$@"
