#!/usr/bin/env bash
# Starts the jobs for one dataset, from where they stopped if they ran before.
#   submit.sh live
#   submit.sh --stop live   # stops them and forgets their progress
set -euo pipefail

stop=false
if [ "${1:-}" = "--stop" ]; then stop=true; shift; fi
dataset=${1:?which dataset?}
[[ $dataset =~ ^[a-z0-9-]+$ ]] || { echo "not a dataset: $dataset" >&2; exit 1; }

job_id() {
  flink list -r 2>/dev/null | awk -v name="telemetry.$dataset" '$0 ~ " " name " " { print $4 }' | head -1
}

if $stop; then
  id=$(job_id)
  if [ -n "$id" ]; then flink cancel "$id"; fi
  rm -rf "/data/jobs/$dataset" "/data/checkpoints/$dataset"
  exit 0
fi

if [ -n "$(job_id)" ]; then echo "$dataset is already running"; exit 0; fi

sql=/tmp/$dataset.sql
progress=/data/checkpoints/$dataset
version=$(sha256sum /opt/telemetry/jobs.sql | cut -c1-12)

# The latest complete checkpoint, but only one made by these same statements.
latest=""
if [ "$(cat "/data/jobs/$dataset" 2>/dev/null)" = "$version" ]; then
  latest=$(find "$progress" -name _metadata -printf '%T@ %h\n' 2>/dev/null |
    sort -rn | head -1 | cut -d' ' -f2)
fi
# Every start makes a new folder. Only the one it carries on from is still needed.
find "$progress" -mindepth 1 -maxdepth 1 ! -path "${latest%/*}" -exec rm -rf {} + 2>/dev/null || true

{
  if [ -n "$latest" ]; then
    echo "SET 'execution.state-recovery.path' = 'file://$latest';"
    echo "$dataset carries on from $latest" >&2
  fi
  sed "s/{dataset}/$dataset/g" /opt/telemetry/jobs.sql
} > "$sql"

sql-client.sh -f "$sql" > "/tmp/$dataset.log" 2>&1 || true
if grep -q "Job ID" "/tmp/$dataset.log"; then
  echo "$version" > "/data/jobs/$dataset"
  echo "$dataset is running"
else
  grep -v '^\s*$' "/tmp/$dataset.log" | tail -40 >&2
  exit 1
fi
