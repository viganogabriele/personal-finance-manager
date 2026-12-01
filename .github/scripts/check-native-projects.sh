#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
project="$(mktemp -d)"
trap 'rm -rf "$project"' EXIT

tar --exclude=node_modules --exclude=.expo --exclude=dist --exclude=android --exclude=ios \
  --exclude=.env --exclude='.env.*' --exclude=personal-data \
  --exclude=credentials.json --exclude='*.keystore' --exclude='*.jks' \
  --exclude='*.p12' --exclude='*.mobileprovision' --exclude='*.apk' --exclude='*.ipa' \
  --exclude='*.p8' --exclude='*.pem' --exclude='*.key' \
  -C "$root/frontend" -cf - . | tar -xf - -C "$project"
ln -s "$root/frontend/node_modules" "$project/node_modules"

cd "$project"
CI=true EXPO_NO_TELEMETRY=1 node "$root/frontend/node_modules/expo/bin/cli" prebuild --no-install --platform all
test -s ios/Podfile
test -s android/gradlew
grep -Eq 'PRODUCT_BUNDLE_IDENTIFIER = "?io[.]github[.]viganogabriele[.]quadra"?;' ios/Quadra.xcodeproj/project.pbxproj
grep -Fq 'path = ../app-intents;' ios/Quadra.xcodeproj/project.pbxproj
grep -Eq "applicationId ['\"]io[.]github[.]viganogabriele[.]quadra['\"]" android/app/build.gradle
printf 'Progetti iOS e Android generati senza firma con gli identificativi di distribuzione.\n'
