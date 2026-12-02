#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
container="quadra-ci-postgres-${RANDOM}-${RANDOM}"
password="$(openssl rand -hex 24)"
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  printf '::add-mask::%s\n' "$password"
fi

docker pull journeyapps/powersync-service:1.29.1
docker run --detach --rm --name "$container" \
  --publish 127.0.0.1::5432 \
  --env POSTGRES_DB=quadra_proto \
  --env POSTGRES_PASSWORD="$password" \
  postgres:16-alpine -c wal_level=logical >/dev/null
trap 'docker stop --time 2 "$container" >/dev/null 2>&1 || true' EXIT

for attempt in {1..60}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d quadra_proto >/dev/null 2>&1; then
    break
  fi
  if [[ "$attempt" == 60 ]]; then
    printf 'PostgreSQL non si è avviato entro 60 secondi.\n' >&2
    exit 1
  fi
  sleep 1
done

docker exec "$container" createdb -U postgres quadra_storage
docker exec "$container" createdb -U postgres quadra_restore
host="$(docker port "$container" 5432/tcp)"
export QUADRA_TEST_DATABASE_URL="postgresql://postgres:$password@$host/quadra_proto"
QUADRA_TEST_POSTGRES_CONTAINER="$container" \
QUADRA_TEST_RESTORE_DATABASE_URL="postgresql://postgres:$password@$host/quadra_restore" \
QUADRA_POWERSYNC_SOURCE_URL="postgresql://postgres:$password@$host/quadra_proto" \
QUADRA_POWERSYNC_STORAGE_URL="postgresql://postgres:$password@$host/quadra_storage" \
  pnpm --dir "$root/backend" test

if [[ -n "${QUADRA_PLAYWRIGHT_PATH:-}" ]]; then
  node "$root/.github/scripts/test-sync-web.mjs" chromium
fi
