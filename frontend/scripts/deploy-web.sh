#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 || "$1" != /* || "$1" == / || ! -d "$1" ]]; then
  printf 'Uso (cartella già creata): bash frontend/scripts/deploy-web.sh /srv/quadra [quadra-web-vX.Y.Z.tar.gz]\n' >&2
  exit 2
fi

frontend="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
destination="$(cd "$1" && pwd -P)"
archive="${2:-}"
exec 9>"$destination/.deploy.lock"
if ! flock -n 9; then
  printf 'Un aggiornamento di Quadra è già in corso.\n' >&2
  exit 1
fi
current="$destination/current"
if [[ -e "$current" && ! -L "$current" ]]; then
  printf '%s esiste già e deve essere un collegamento simbolico.\n' "$current" >&2
  exit 1
fi

install -d -m 0755 -- "$destination/releases"
release="$(mktemp -d "$destination/releases/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")"
target="releases/${release##*/}"
cleanup() {
  if [[ "$(readlink -- "$current" 2>/dev/null || true)" != "$target" ]]; then
    rm -rf -- "$release"
  fi
}
trap cleanup EXIT

if [[ -n "$archive" ]]; then
  test -f "$archive"
  tar -xzf "$archive" -C "$release"
else
  pnpm --dir "$frontend" install --frozen-lockfile
  pnpm --dir "$frontend" build:web
  # Copy hidden assets too, including the SQLite WebAssembly under assets/node_modules/.pnpm.
  cp -a -- "$frontend/dist/." "$release/"
fi
for file in index.html quadra.webmanifest quadra-sw.js; do
  test -s "$release/$file"
done
# The Android APK (publish-apk.sh) lives outside the releases: link it into every new release.
# An APK published with the old layout (a real android/ folder in the active release) moves to shared/ first.
if [[ ! -e "$destination/shared/android" && -d "$current/android" && ! -L "$current/android" ]]; then
  install -d -m 0755 -- "$destination/shared"
  cp -a -- "$current/android" "$destination/shared/android"
fi
if [[ -d "$destination/shared/android" && ! -e "$release/android" ]]; then
  ln -s -- ../../shared/android "$release/android"
fi
chmod -R a+rX -- "$release"
ln -s -- "$target" "$release/.current-link"
mv -Tf -- "$release/.current-link" "$current"
printf 'Quadra pubblicata in %s\n' "$current"
