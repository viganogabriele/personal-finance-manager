#!/usr/bin/env bash
set -euo pipefail

# Publishes a signed APK directory (apk-manifest.json + quadra-*.apk + SHA256SUMS) into the homelab Web root (P5-04).
# Usage: bash frontend/scripts/publish-apk.sh /srv/quadra frontend/dist-apk
if [[ $# != 2 || "$1" != /* || ! -d "$1/current" || ! -f "$2/apk-manifest.json" ]]; then
  printf 'Uso: bash frontend/scripts/publish-apk.sh /srv/quadra frontend/dist-apk\n' >&2
  exit 2
fi

dest="$(cd "$1/current" && pwd -P)/android"
src="$(cd "$2" && pwd -P)"
tmp="$(mktemp -d "${dest}.tmp-XXXXXXXX")"
trap 'rm -rf -- "$tmp"' EXIT

cp -a -- "$src/." "$tmp/"
chmod -R a+rX -- "$tmp"
rm -rf -- "$dest"
mv -T -- "$tmp" "$dest"
printf 'APK pubblicato su %s\n' "$dest"
