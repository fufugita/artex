#!/usr/bin/env bash
# ONE-TIME operator step (needs sudo): allow the NixOS-hosted artex stack to
# reach hanu bridge services over the tailnet. Scoped to nixos's tailnet IP.
#   9876  — naevis serve bridge (now bound to the tailnet IP)
#   18889 — hexstrike forward (real REST stays loopback :8889). Same warning
#           as ufw-allow-naevis-bridge.sh: hexstrike is an UNAUTH RCE endpoint
#           by design; this rule exposes it to the nixos box only.
IP=${1:-100.97.32.115}   # nixos tailnet IP
sudo ufw allow from "$IP" to any port 9876 proto tcp comment 'naevis serve bridge (nixos artex only)'
sudo ufw allow from "$IP" to any port 18889 proto tcp comment 'hexstrike REST forward - UNAUTH RCE endpoint, nixos artex only'
sudo ufw reload
sudo ufw status | grep -E '9876|18889'
