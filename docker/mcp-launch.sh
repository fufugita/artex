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
  [ -f "$db/cert9.db" ] || certutil -d "sql:$db" -N --empty-password >/dev/null 2>&1
  have="$(certutil -d "sql:$db" -L -n artex-mitm -a 2>/dev/null | tr -d '\r\n ')"
  want="$(sed -n '/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/p' "$ca" | tr -d '\r\n ')"
  if [ "$have" != "$want" ]; then
    certutil -d "sql:$db" -D -n artex-mitm >/dev/null 2>&1
    certutil -d "sql:$db" -A -n artex-mitm -t "C,," -i "$ca" >/dev/null 2>&1
  fi
fi
if [ "${MCP_XVFB:-0}" = "1" ] && command -v xvfb-run >/dev/null 2>&1; then
  exec xvfb-run -a -s "-screen 0 1920x1080x24 -nolisten tcp" "$@"
fi
exec "$@"
