#!/usr/bin/env bash
# Puts back daily totals from a file that backup.sh made:
#
#   sudo ./restore.sh daily-2027-01-04.csv.gz
#
# Totals that are newer than the backup stay as they are.
set -euo pipefail
file="$(realpath "${1:?Add the backup file}")"
cd "$(dirname "$0")/.."

# shellcheck disable=SC2016 # The password is filled in inside the container.
gzip -dc "$file" | docker compose exec -T clickhouse sh -c \
  'clickhouse-client --user writer --password "$CLICKHOUSE_WRITER_PASSWORD" --query "$1"' \
  sh "INSERT INTO bi_live.daily FORMAT CSVWithNames"
echo "Put back $(($(gzip -dc "$file" | wc -l) - 1)) daily totals."
