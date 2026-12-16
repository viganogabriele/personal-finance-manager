#!/usr/bin/env bash
set -euo pipefail

# Packages frontend/dist into a verifiable Web release tarball and runs a smoke test on the unpacked archive (P6-08).
# Usage: bash .github/scripts/package-web-release.sh <tag> [out-dir]
tag="${1:-dev}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
out="${2:-$root/dist-release}"
dist="$root/frontend/dist"

for required in index.html quadra.webmanifest quadra-sw.js; do
  if [[ ! -s "$dist/$required" ]]; then
    printf 'Manca %s in %s. Esegui prima pnpm --dir frontend build:web.\n' "$required" "$dist" >&2
    exit 1
  fi
done

mkdir -p "$out"
archive_name="quadra-web-${tag}.tar.gz"
archive_path="$out/$archive_name"

# Pack from inside dist so hidden directories (e.g. assets/node_modules/.pnpm) are preserved cleanly.
tar -czf "$archive_path" -C "$dist" .
(cd "$out" && sha256sum "$archive_name" > SHA256SUMS)
sha="$(awk '{print $1}' "$out/SHA256SUMS")"
commit="$(git -C "$root" rev-parse HEAD 2>/dev/null || printf 'unknown')"
file_count="$(find "$dist" -type f | wc -l | tr -d ' ')"

cat > "$out/release-manifest.json" <<EOF
{
  "tag": "${tag}",
  "commit": "${commit}",
  "builtAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "archive": "${archive_name}",
  "sha256": "${sha}",
  "fileCount": ${file_count}
}
EOF

# Smoke test on the produced archive: verify checksum, extract, check required PWA files, optionally run Chromium E2E.
verify_dir="$(mktemp -d)"
trap 'rm -rf -- "$verify_dir"' EXIT
(cd "$out" && sha256sum -c SHA256SUMS >/dev/null)
tar -xzf "$archive_path" -C "$verify_dir"
for required in index.html quadra.webmanifest quadra-sw.js; do
  test -s "$verify_dir/$required"
done
diff -qr "$dist" "$verify_dir"

if [[ "${QUADRA_SKIP_RELEASE_BROWSER_SMOKE:-0}" != "1" && -n "${QUADRA_PLAYWRIGHT_PATH:-}" ]]; then
  QUADRA_WEB_DIST="$verify_dir" node "$root/.github/scripts/test-web-release.cjs" chromium
fi

printf 'Pacchetto Web verificato: %s (%s file, sha256=%s)\n' "$archive_path" "$file_count" "$sha"
