#!/usr/bin/env bash
# ONE-TIME operator step (needs sudo): allow the console container to reach
# host bridge services. Scope: compose network subnet only.
#   9876 — naevis serve bridge (gate events + findings + engagement state)
#   8889 — hexstrike-ai REST backend. ⚠ UNAUTHENTICATED host-RCE endpoint by
#          design (it exists to run offensive tooling). Exposure is scoped to
#          the artex container's fixed IP — NOT the whole compose subnet — so
#          only the console can reach it. ufw only guards the network path;
#          the app-layer boundary is the target gate (operator approval on
#          scoped-out calls).
IP=${1:-172.19.0.2}   # artex container IP (fixed by compose subnet)
sudo ufw allow from "$IP" to any port 9876 proto tcp comment 'naevis serve bridge (console gate events)'
sudo ufw allow from "$IP" to any port 8889 proto tcp comment 'hexstrike REST — UNAUTH RCE endpoint, console container only'
sudo ufw reload
echo done
