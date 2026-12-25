#!/usr/bin/env bash
# Starts Flink, then every job that should be running. Also after a crash.
set -euo pipefail
rm -f /tmp/ready

/docker-entrypoint.sh jobmanager &
manager=$!
trap 'kill -TERM $manager' TERM INT

until curl -sf localhost:8081/overview > /dev/null; do
  kill -0 $manager 2>/dev/null || exit 1
  sleep 1
done

# Tests add datasets of their own, which have to come back after a crash as well.
for dataset in $(printf '%s\n' ${DATASETS:?} $(ls /data/jobs) | sort -u); do
  until /opt/telemetry/submit.sh "$dataset"; do
    echo "could not start $dataset, trying again" >&2
    sleep 5
  done
done
touch /tmp/ready
wait $manager
