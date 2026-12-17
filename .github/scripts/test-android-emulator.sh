#!/usr/bin/env bash
set -euo pipefail

# End-to-end smoke test of the Android APK on an Android Emulator with synthetic data (P5-01).
# Usage: bash .github/scripts/test-android-emulator.sh <path-to-apk> [package-name] [out-dir]
apk="${1:?Passa il percorso del file APK}"
pkg="${2:-dev.quadra.preview}"
out="${3:-/tmp/quadra-android-e2e}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
fixture="$root/project-docs/personal-finance-manager/fixtures/1money-sample-it.csv"

mkdir -p "$out"
test -s "$apk"
test -s "$fixture"

adb wait-for-device
for _ in $(seq 1 60); do
  [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == "1" ]] && break
  sleep 2
done
adb shell input keyevent 82 || true
adb logcat -c

adb install -r -g "$apk"
adb push "$fixture" /sdcard/Download/1money-sample-it.csv >/dev/null

# Launch Quadra and verify the process stays alive with no fatal crash.
adb shell am start -W -n "${pkg}/.MainActivity"
sleep 6
pid="$(adb shell pidof "$pkg" | tr -d '\r')"
if [[ -z "$pid" ]]; then
  adb logcat -d -t 200 >&2
  printf 'Quadra (%s) non è in esecuzione dopo il lancio.\n' "$pkg" >&2
  exit 1
fi

adb exec-out screencap -p > "$out/01-launch.png"
adb shell uiautomator dump /sdcard/quadra-ui.xml >/dev/null
adb pull /sdcard/quadra-ui.xml "$out/01-launch.xml" >/dev/null

# Enter the synthetic demo profile when the welcome button is shown.
# shellcheck disable=SC2016 # JavaScript template literal, not shell.
coords="$(node -e '
  const fs = require("node:fs");
  const xml = fs.readFileSync(process.argv[1], "utf8");
  const match = xml.match(/(?:text|content-desc)="Prova con dati demo"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (match) {
    const x = Math.round((Number(match[1]) + Number(match[3])) / 2);
    const y = Math.round((Number(match[2]) + Number(match[4])) / 2);
    process.stdout.write(`${x} ${y}`);
  }
' "$out/01-launch.xml")"

if [[ -n "$coords" ]]; then
  # shellcheck disable=SC2086
  adb shell input tap $coords
  sleep 8
  adb exec-out screencap -p > "$out/02-demo-home.png"
  adb shell uiautomator dump /sdcard/quadra-ui-demo.xml >/dev/null
  adb pull /sdcard/quadra-ui-demo.xml "$out/02-demo-home.xml" >/dev/null
  grep -qE 'Profilo demo|Categorie|Conti' "$out/02-demo-home.xml"
fi

# Test deep link to new expense (also exercised by P5-03 Android shortcuts).
adb shell am start -W -a android.intent.action.VIEW -d "quadra://movement?kind=expense" "$pkg"
sleep 4
adb exec-out screencap -p > "$out/03-quick-add.png"

if adb logcat -d | grep -q "FATAL EXCEPTION"; then
  adb logcat -d | grep -A 30 "FATAL EXCEPTION" >&2
  exit 1
fi

printf 'Android E2E verificato su %s (screenshot in %s)\n' "$pkg" "$out"
