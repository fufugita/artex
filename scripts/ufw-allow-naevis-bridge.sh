#!/usr/bin/env bash
# ONE-TIME operator step (needs sudo): allow the console container to POST gate
# events to the naevis serve bridge on the host. Scope: compose network subnet only.
sudo ufw allow from 172.19.0.0/16 to any port 9876 proto tcp comment 'naevis serve bridge (console gate events)'
sudo ufw reload
echo done
