#!/usr/bin/env bash
set -euo pipefail

# Builds and signs a release Android APK using the owner's local keystore (P5-04).
# Credentials are read only from environment variables and never stored in the repository.
# They reach Gradle as ORG_GRADLE_PROJECT_* environment variables, never as command-line arguments
# (arguments are visible to every user in `ps`).
#
# versionCode: Android installs an update only if its versionCode is higher than the installed one.
# By default it is the number of minutes since 1970-01-01 UTC, so every new build is higher than the
# previous one (about 29 million in 2026, far below the Android limit of 2100000000).
# To rebuild with a chosen number set QUADRA_ANDROID_VERSION_CODE (integer, 1-2100000000).
: "${QUADRA_ANDROID_KEYSTORE_PATH:?Imposta QUADRA_ANDROID_KEYSTORE_PATH sul tuo keystore .p12/.jks}"
: "${QUADRA_ANDROID_KEYSTORE_PASSWORD:?Imposta QUADRA_ANDROID_KEYSTORE_PASSWORD}"
: "${QUADRA_ANDROID_KEY_ALIAS:?Imposta QUADRA_ANDROID_KEY_ALIAS}"
: "${QUADRA_ANDROID_KEY_PASSWORD:?Imposta QUADRA_ANDROID_KEY_PASSWORD}"

test -f "$QUADRA_ANDROID_KEYSTORE_PATH"
keystore="$(cd "$(dirname "$QUADRA_ANDROID_KEYSTORE_PATH")" && pwd -P)/$(basename "$QUADRA_ANDROID_KEYSTORE_PATH")"
frontend="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="${1:-$frontend/dist-apk}"
version="$(node -e 'console.log(JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).expo.version)' "$frontend/app.json")"
version_code="${QUADRA_ANDROID_VERSION_CODE:-$(( $(date -u +%s) / 60 ))}"
if [[ ! "$version_code" =~ ^[1-9][0-9]{0,9}$ ]] || (( version_code > 2100000000 )); then
  printf 'QUADRA_ANDROID_VERSION_CODE deve essere un intero tra 1 e 2100000000.\n' >&2
  exit 2
fi

cd "$frontend"
pnpm install --frozen-lockfile
pnpm exec expo prebuild --no-install --platform android

# Expo writes app.json android.versionCode into build.gradle: replace it with the one for this build.
gradle_file="$frontend/android/app/build.gradle"
sed -i -E "s/^([[:space:]]*)versionCode[[:space:]].*/\\1versionCode ${version_code}/" "$gradle_file"
grep -Eq "^[[:space:]]*versionCode ${version_code}\$" "$gradle_file"

cd "$frontend/android"
# Bash cannot export names with dots, so Node starts Gradle with the extra variables.
QUADRA_ANDROID_KEYSTORE_FILE="$keystore" node -e '
  const { spawnSync } = require("node:child_process");
  const env = {
    ...process.env,
    "ORG_GRADLE_PROJECT_android.injected.signing.store.file": process.env.QUADRA_ANDROID_KEYSTORE_FILE,
    "ORG_GRADLE_PROJECT_android.injected.signing.store.password": process.env.QUADRA_ANDROID_KEYSTORE_PASSWORD,
    "ORG_GRADLE_PROJECT_android.injected.signing.key.alias": process.env.QUADRA_ANDROID_KEY_ALIAS,
    "ORG_GRADLE_PROJECT_android.injected.signing.key.password": process.env.QUADRA_ANDROID_KEY_PASSWORD,
  };
  const result = spawnSync("./gradlew", ["--no-daemon", ":app:assembleRelease", "-PreactNativeArchitectures=arm64-v8a"], { env, stdio: "inherit" });
  process.exit(result.status ?? 1);
'

mkdir -p "$out"
apk_name="quadra-${version}.apk"
cp -f "$frontend/android/app/build/outputs/apk/release/app-release.apk" "$out/$apk_name"
(cd "$out" && sha256sum "$apk_name" > SHA256SUMS)
sha="$(awk '{print $1}' "$out/SHA256SUMS")"

cat > "$out/apk-manifest.json" <<JSON
{
  "version": "${version}",
  "versionCode": ${version_code},
  "file": "${apk_name}",
  "sha256": "${sha}",
  "builtAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
JSON

printf 'APK firmato pronto: %s (versionCode %s, sha256=%s)\n' "$out/$apk_name" "$version_code" "$sha"
