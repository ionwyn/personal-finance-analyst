#!/usr/bin/env bash
# Sends the daily totals to BACKUP_URL. They are the only thing the app can't send again,
# and nothing in them leads back to a person. install.sh runs this every week.
set -euo pipefail
cd "$(dirname "$0")/.."

backup_url="$(sed -n 's/^BACKUP_URL="\(.*\)"$/\1/p' .env)"
if [[ -z "$backup_url" ]]; then
  echo "BACKUP_URL in .env is empty, so nothing was backed up." >&2
  exit 1
fi

file="$(mktemp)"
trap 'rm -f "$file"' EXIT
# shellcheck disable=SC2016 # The password is filled in inside the container.
docker compose exec -T clickhouse sh -c \
  'clickhouse-client --user writer --password "$CLICKHOUSE_WRITER_PASSWORD" --query "$1"' \
  sh "SELECT * FROM bi_live.daily FINAL ORDER BY day FORMAT CSVWithNames" | gzip > "$file"

# Read from a file rather than the command line, where other programs could see the address.
curl --fail --silent --show-error --retry 3 --upload-file "$file" --config - \
  <<< "url = \"${backup_url%/}/daily-$(date -u +%F).csv.gz\""
echo "Backed up $(($(gzip -dc "$file" | wc -l) - 1)) daily totals."
