#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
project="$(mktemp -d)"
trap 'rm -rf "$project"' EXIT

tar --exclude=node_modules --exclude=.expo --exclude=dist --exclude=android --exclude=ios \
  --exclude=.env --exclude='.env.*' --exclude=personal-data \
  -C "$root/frontend" -cf - . | tar -xf - -C "$project"
ln -s "$root/frontend/node_modules" "$project/node_modules"

cd "$project"
node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';

const app = JSON.parse(readFileSync('app.json', 'utf8'));
app.expo.ios = { ...app.expo.ios, bundleIdentifier: 'dev.quadra.ci' };
app.expo.android = { ...app.expo.android, package: 'dev.quadra.ci' };
writeFileSync('app.json', JSON.stringify(app, null, 2));
JS

CI=true EXPO_NO_TELEMETRY=1 node "$root/frontend/node_modules/expo/bin/cli" prebuild --no-install --platform all
test -s ios/Podfile
test -s android/gradlew
grep -Fq 'dev.quadra.ci' ios/Quadra.xcodeproj/project.pbxproj
grep -Fq 'path = ../app-intents;' ios/Quadra.xcodeproj/project.pbxproj
grep -Fq 'dev.quadra.ci' android/app/build.gradle
printf 'Progetti iOS e Android generati con identificativi temporanei.\n'
