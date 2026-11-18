#!/usr/bin/env bash
# ONE-TIME operator step (needs sudo): allow the console container to reach
# host bridge services. Scope: compose network subnet only.
#   9876 — naevis serve bridge (gate events + findings + engagement state)
#   8889 — hexstrike-ai HTTP backend (offensive tooling MCP)
sudo ufw allow from 172.19.0.0/16 to any port 9876 proto tcp comment 'naevis serve bridge (console gate events)'
sudo ufw allow from 172.19.0.0/16 to any port 8889 proto tcp comment 'hexstrike-ai backend (console MCP)'
sudo ufw reload
echo done
