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
# Permission texts are Quadra's own, and nothing asks for the microphone (Quadra never records audio).
grep -Fq 'Quadra usa la fotocamera per leggere gli scontrini' ios/Quadra/Info.plist
grep -Fq 'Quadra usa Face ID' ios/Quadra/Info.plist
! grep -q 'NSMicrophoneUsageDescription' ios/Quadra/Info.plist
grep -Eq 'RECORD_AUDIO" tools:node="remove"' android/app/src/main/AndroidManifest.xml
# P3-04: the widget extension is part of the project and shares the App Group with the app.
grep -Fq 'QuadraWidget' ios/Quadra.xcodeproj/project.pbxproj
grep -Fq 'group.io.github.viganogabriele.quadra' ios/Quadra/Quadra.entitlements
# P3-01: the development build (dev client, internal distribution on the owner's registered iPhone) stays configured.
node -e "
const eas = require('$root/frontend/eas.json');
const pkg = require('$root/frontend/package.json');
const dev = eas.build.development;
if (!dev || dev.developmentClient !== true || dev.distribution !== 'internal' || !pkg.dependencies['expo-dev-client']) process.exit(1);
// P3-05: TestFlight builds number themselves (EAS keeps the build number).
const preview = eas.build.preview;
if (!preview || preview.distribution !== 'store' || preview.autoIncrement !== true || eas.cli.appVersionSource !== 'remote') process.exit(1);
"
printf 'Progetti iOS e Android generati senza firma con gli identificativi di distribuzione, e profilo di sviluppo pronto.\n'
