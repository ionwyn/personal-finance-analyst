#!/usr/bin/env bash
# Sets up the event platform on a fresh Ubuntu server. See README.md in this folder.
#
#   sudo ./install.sh telemetry.example.com
#
# Safe to run again: it keeps the passwords and the data, and starts what has changed.
# The name is only needed the first time, or to change it.
set -euo pipefail

domain="${1:-}"
folder="$(cd "$(dirname "$0")/.." && pwd)"
env_file="$folder/.env"

if [[ $EUID -ne 0 ]]; then
  echo "Run this with sudo." >&2
  exit 1
fi
if [[ (-n "$domain" || ! -f "$env_file") && ! "$domain" =~ ^[a-z0-9.-]+$ ]]; then
  echo "Add the server's name, such as: sudo $0 telemetry.example.com" >&2
  exit 1
fi

# From Ubuntu itself, so its automatic security updates cover Docker too.
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq curl docker.io docker-buildx docker-compose-v2
systemctl enable --now docker

if [[ ! -f "$env_file" ]]; then
  secret() { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
  (
    umask 077
    cat > "$env_file" <<EOF
# Made by server/install.sh. Git ignores this file.
# The app needs the next two lines.
TELEMETRY_GATEWAY_URL=""
TELEMETRY_GATEWAY_KEY="$(secret)"

TELEMETRY_SIMULATOR_KEY="$(secret)"
CLICKHOUSE_WRITER_PASSWORD="$(secret)"
CLICKHOUSE_READER_PASSWORD="$(secret)"

TELEMETRY_DOMAIN=""
# Every docker compose command in this folder uses these.
COMPOSE_FILE="compose.yml:server/compose.yml"
COMPOSE_PROFILES="live"

# Where the weekly backup goes: an address that only accepts new files.
BACKUP_URL=""
EOF
  )
fi
if [[ -n "$domain" ]]; then
  sed -i "s|^TELEMETRY_DOMAIN=.*|TELEMETRY_DOMAIN=\"$domain\"|
    s|^TELEMETRY_GATEWAY_URL=.*|TELEMETRY_GATEWAY_URL=\"https://$domain\"|" "$env_file"
fi

cd "$folder"
docker compose up --detach --build --wait --remove-orphans
docker image prune --force > /dev/null

cat > /etc/systemd/system/telemetry-backup.service <<EOF
[Unit]
Description=Back up the event platform's daily totals
After=docker.service

[Service]
Type=oneshot
ExecStart="$folder/server/backup.sh"
EOF
cat > /etc/systemd/system/telemetry-backup.timer <<'EOF'
[Unit]
Description=Back up the event platform's daily totals every week

[Timer]
OnCalendar=weekly
RandomizedDelaySec=1h
Persistent=true

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now telemetry-backup.timer

echo
echo "The event platform is running. To see the two lines the app needs:"
echo "  sudo grep ^TELEMETRY_GATEWAY $env_file"
