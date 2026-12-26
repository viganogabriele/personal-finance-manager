#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
project="$(mktemp -d)"
trap 'rm -rf "$project"' EXIT

tar --exclude='./node_modules' --exclude='./.expo' --exclude='./dist' --exclude='./android' --exclude='./ios' \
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
grep -Fq 'NSPhotoLibraryUsageDescription' ios/Quadra/Info.plist
! grep -q 'NSMicrophoneUsageDescription' ios/Quadra/Info.plist
grep -Eq 'RECORD_AUDIO" tools:node="remove"' android/app/src/main/AndroidManifest.xml
# P3-03 & P3-04: iOS App Intents (including AddIncomeIntent) and WidgetKit privacy redaction + App Group.
grep -Fq 'QuadraWidget' ios/Quadra.xcodeproj/project.pbxproj
grep -Fq 'group.io.github.viganogabriele.quadra' ios/Quadra/Quadra.entitlements
grep -Fq 'struct AddIncomeIntent' app-intents/QuadraIntents.swift
grep -Fq '.privacySensitive()' targets/widget/Widgets.swift
# P5-03 & Android system parity: 3 launcher shortcuts with icons, Share target intent filters, local modules & QS tile.
test -s android/app/src/main/res/xml/quadra_shortcuts.xml
grep -Fq 'android:shortcutId="new_expense"' android/app/src/main/res/xml/quadra_shortcuts.xml
grep -Fq 'android:shortcutId="new_income"' android/app/src/main/res/xml/quadra_shortcuts.xml
grep -Fq 'android:shortcutId="scan_receipt"' android/app/src/main/res/xml/quadra_shortcuts.xml
grep -Fq 'android:icon="@drawable/ic_shortcut_expense"' android/app/src/main/res/xml/quadra_shortcuts.xml
grep -Fq 'android:targetPackage="io.github.viganogabriele.quadra"' android/app/src/main/res/xml/quadra_shortcuts.xml
grep -Fq 'android.app.shortcuts' android/app/src/main/AndroidManifest.xml
grep -Fq 'android.intent.action.SEND' android/app/src/main/AndroidManifest.xml
grep -Fq 'android:mimeType="text/plain"' android/app/src/main/AndroidManifest.xml
grep -Fq 'android:mimeType="image/*"' android/app/src/main/AndroidManifest.xml
test -s modules/android-widgets/expo-module.config.json
test -s modules/android-system/expo-module.config.json
test -s modules/receipt-vision/expo-module.config.json
grep -Fq 'QuadraQuickAddTileService' modules/android-system/android/src/main/AndroidManifest.xml
# Verify expo-modules-autolinking actually resolves all three local Android native modules with Gradle projects.
node -e "
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const localBin = path.join(process.cwd(), 'node_modules/.pnpm/node_modules/.bin/expo-modules-autolinking');
let bin = fs.existsSync(localBin) ? localBin : '';
if (!bin) {
  const pkgPath = require.resolve('expo-modules-autolinking/package.json', { paths: [path.join(process.cwd(), 'node_modules/expo'), process.cwd()] });
  const pkg = require(pkgPath);
  bin = path.join(path.dirname(pkgPath), pkg.bin['expo-modules-autolinking']);
}
const resolved = JSON.parse(execFileSync(bin.endsWith('.js') ? process.execPath : bin, bin.endsWith('.js') ? [bin, 'resolve', '-p', 'android', '--json'] : ['resolve', '-p', 'android', '--json'], { cwd: process.cwd(), encoding: 'utf8' }));
for (const name of ['android-system', 'android-widgets', 'receipt-vision']) {
  const mod = resolved.modules.find(item => item.packageName === name);
  if (!mod || !Array.isArray(mod.projects) || mod.projects.length === 0) {
    console.error('Modulo Android locale non risolto da expo-modules-autolinking:', name);
    process.exit(1);
  }
}
"
# P3-01, P3-05, P5-01, P5-04: EAS build profiles stay configured.
node -e "
const eas = require('$root/frontend/eas.json');
const pkg = require('$root/frontend/package.json');
const dev = eas.build.development;
if (!dev || dev.developmentClient !== true || dev.distribution !== 'internal' || !pkg.dependencies['expo-dev-client']) process.exit(1);
// P3-05: TestFlight builds number themselves (EAS keeps the build number).
const preview = eas.build.preview;
if (!preview || preview.distribution !== 'store' || preview.autoIncrement !== true || eas.cli.appVersionSource !== 'remote') process.exit(1);
// P5-01 & release: Android preview produces an APK; release profile targets store.
const androidPreview = eas.build['android-preview'];
if (!androidPreview || androidPreview.android?.buildType !== 'apk') process.exit(1);
const release = eas.build.release;
if (!release || release.distribution !== 'store') process.exit(1);
"
printf 'Progetti iOS e Android generati senza firma con gli identificativi, scorciatoie, widget, share target e profili EAS pronti.\n'
