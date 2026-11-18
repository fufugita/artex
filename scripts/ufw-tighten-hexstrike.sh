#!/usr/bin/env bash
# Replace the earlier broad /16 grants with per-container-IP narrow rules.
sudo ufw status numbered | grep -E '9876|8889'
sudo ufw delete allow from 172.19.0.0/16 to any port 9876 proto tcp
sudo ufw delete allow from 172.19.0.0/16 to any port 8889 proto tcp
sudo ufw allow from 172.19.0.2 to any port 9876 proto tcp comment 'naevis serve bridge (artex only)'
sudo ufw allow from 172.19.0.2 to any port 8889 proto tcp comment 'hexstrike REST — artex only'
sudo ufw reload
sudo ufw status | grep -E '9876|8889'
