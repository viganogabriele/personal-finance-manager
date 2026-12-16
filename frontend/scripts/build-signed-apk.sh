#!/usr/bin/env bash
set -euo pipefail

# Builds and signs a release Android APK using the owner's local keystore (P5-04).
# Credentials are read only from environment variables and never stored in the repository.
: "${QUADRA_ANDROID_KEYSTORE_PATH:?Imposta QUADRA_ANDROID_KEYSTORE_PATH sul tuo keystore .p12/.jks}"
: "${QUADRA_ANDROID_KEYSTORE_PASSWORD:?Imposta QUADRA_ANDROID_KEYSTORE_PASSWORD}"
: "${QUADRA_ANDROID_KEY_ALIAS:?Imposta QUADRA_ANDROID_KEY_ALIAS}"
: "${QUADRA_ANDROID_KEY_PASSWORD:?Imposta QUADRA_ANDROID_KEY_PASSWORD}"

test -f "$QUADRA_ANDROID_KEYSTORE_PATH"
frontend="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="${1:-$frontend/dist-apk}"
version="$(node -e "console.log(JSON.parse(require('node:fs').readFileSync('$frontend/app.json','utf8')).expo.version)")"
version_code="$(node -e "console.log(JSON.parse(require('node:fs').readFileSync('$frontend/app.json','utf8')).expo.android.versionCode)")"

cd "$frontend"
pnpm install --frozen-lockfile
pnpm exec expo prebuild --no-install --platform android

cd "$frontend/android"
./gradlew --no-daemon :app:assembleRelease \
  -PreactNativeArchitectures=arm64-v8a \
  -Pandroid.injected.signing.store.file="$QUADRA_ANDROID_KEYSTORE_PATH" \
  -Pandroid.injected.signing.store.password="$QUADRA_ANDROID_KEYSTORE_PASSWORD" \
  -Pandroid.injected.signing.key.alias="$QUADRA_ANDROID_KEY_ALIAS" \
  -Pandroid.injected.signing.key.password="$QUADRA_ANDROID_KEY_PASSWORD"

mkdir -p "$out"
apk_name="quadra-${version}.apk"
cp -f "$frontend/android/app/build/outputs/apk/release/app-release.apk" "$out/$apk_name"
(cd "$out" && sha256sum "$apk_name" > SHA256SUMS)
sha="$(awk '{print $1}' "$out/SHA256SUMS")"

cat > "$out/apk-manifest.json" <<EOF
{
  "version": "${version}",
  "versionCode": ${version_code},
  "file": "${apk_name}",
  "sha256": "${sha}",
  "builtAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF

printf 'APK firmato pronto: %s (sha256=%s)\n' "$out/$apk_name" "$sha"
