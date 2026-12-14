#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 || "$1" != /* || "$1" == / || ! -d "$1" ]]; then
  printf 'Uso (cartella già creata): bash frontend/scripts/deploy-web.sh /srv/quadra\n' >&2
  exit 2
fi

frontend="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
destination="$(cd "$1" && pwd -P)"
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

pnpm --dir "$frontend" install --frozen-lockfile
pnpm --dir "$frontend" build:web
for file in index.html quadra.webmanifest quadra-sw.js; do
  test -s "$frontend/dist/$file"
done

install -d -m 0755 -- "$destination/releases"
release="$(mktemp -d "$destination/releases/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")"
target="releases/${release##*/}"
cleanup() {
  if [[ "$(readlink -- "$current")" != "$target" ]]; then
    rm -rf -- "$release"
  fi
}
trap cleanup EXIT

# Copy hidden assets too, including the SQLite WebAssembly under assets/node_modules/.pnpm.
cp -a -- "$frontend/dist/." "$release/"
chmod -R a+rX -- "$release"
ln -s -- "$target" "$release/.current-link"
mv -Tf -- "$release/.current-link" "$current"
printf 'Quadra pubblicata in %s\n' "$current"
