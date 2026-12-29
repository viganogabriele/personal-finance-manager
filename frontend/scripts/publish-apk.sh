#!/usr/bin/env bash
set -euo pipefail

# Publishes a signed APK directory (apk-manifest.json + quadra-*.apk + SHA256SUMS) into the homelab Web root (P5-04).
# The APK lives in <dest>/shared/android, outside the Web releases, so later deploy-web.sh runs keep it:
# every release gets an "android" symlink to that folder.
# Usage: bash frontend/scripts/publish-apk.sh /srv/quadra frontend/dist-apk
if [[ $# != 2 || "$1" != /* || "$1" == / || ! -d "$1" || ! -f "$2/apk-manifest.json" ]]; then
  printf 'Uso: bash frontend/scripts/publish-apk.sh /srv/quadra frontend/dist-apk\n' >&2
  exit 2
fi

destination="$(cd "$1" && pwd -P)"
src="$(cd "$2" && pwd -P)"
exec 9>"$destination/.deploy.lock"
if ! flock -n 9; then
  printf 'Un aggiornamento di Quadra è già in corso.\n' >&2
  exit 1
fi

install -d -m 0755 -- "$destination/shared"
dest="$destination/shared/android"
stamp="$(date -u +%Y%m%d%H%M%S)"
next_name=".android-release-${stamp}-$$"
next="$destination/shared/$next_name"
tmp_link="$destination/shared/.android.next.$$"
trap 'rm -rf -- "$next" "$tmp_link"' EXIT

install -d -m 0755 -- "$next"
cp -a -- "$src/." "$next/"
chmod -R a+rX -- "$next"
ln -s -- "$next_name" "$tmp_link"

previous=""
if [[ -L "$dest" ]]; then
  previous="$(readlink -f -- "$dest" || true)"
  mv -Tf -- "$tmp_link" "$dest"
  trap - EXIT
  if [[ -n "$previous" && "$previous" != "$next" && "$previous" == "$destination/shared/"* ]]; then
    rm -rf -- "$previous"
  fi
else
  # First migration from a plain directory to an atomic symlink swap.
  backup="$destination/shared/.android-prev.$$"
  if [[ -e "$dest" ]]; then
    mv -T -- "$dest" "$backup"
  fi
  mv -T -- "$tmp_link" "$dest"
  trap - EXIT
  rm -rf -- "$backup"
fi

# Link the shared folder into the active release. Releases published before this layout had a real
# android/ folder inside the release: replace it with the link.
current="$destination/current"
if [[ -L "$current" ]]; then
  release="$(cd "$current" && pwd -P)"
  if [[ ! -L "$release/android" ]]; then
    rm -rf -- "$release/android"
    ln -s -- ../../shared/android "$release/android"
  fi
fi
printf 'APK pubblicato su %s\n' "$dest"
