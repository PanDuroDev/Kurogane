#!/usr/bin/env bash
# Installs Ubuntu packages on a CI runner: apt-install.sh <package or .deb>...
# Each runner is given a nearby mirror, and now and then one crawls: 176 MB
# that take seconds elsewhere were not down after 15 minutes. A download that
# takes too long is dropped and goes on from Ubuntu's main server.
set -euo pipefail

first="${APT_FIRST_LIMIT:-120}"
second="${APT_SECOND_LIMIT:-300}"

# What a stopped try has finished stays in apt's cache for the next one.
download() {
  local limit="$1"
  shift
  sudo timeout -k 10 "$limit" sh -c \
    'apt-get -o Acquire::Retries=3 update && apt-get -o Acquire::Retries=3 install -y --download-only "$@"' apt "$@"
}

if ! download "$first" "$@"; then
  echo "::warning::The package mirror was too slow. Trying archive.ubuntu.com."
  for list in /etc/apt/apt-mirrors.txt /etc/apt/sources.list /etc/apt/sources.list.d/*; do
    [ -f "$list" ] || continue
    sudo sed -i -E 's#https?://[A-Za-z0-9.-]+\.archive\.ubuntu\.com/ubuntu#http://archive.ubuntu.com/ubuntu#g' "$list"
  done
  download "$second" "$@"
fi
sudo apt-get install -y "$@"
