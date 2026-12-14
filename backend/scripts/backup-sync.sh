#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# != 1 || "$1" != /* || ! -d "$1" ]]; then
  printf 'Uso: bash backend/scripts/backup-sync.sh /percorso/backup\n' >&2
  exit 2
fi

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
temporary="$(mktemp "$1/.quadra-sync-$stamp.XXXXXXXX")"
trap 'rm -f -- "$temporary"' EXIT

pg_dump --no-password --dbname="service=${PGSERVICE:-quadra}" --format=custom --file="$temporary"
pg_restore --list "$temporary" >/dev/null

name="${temporary##*/}"
backup="$1/${name#.}.dump"
mv -T -- "$temporary" "$backup"
printf '%s\n' "$backup"
