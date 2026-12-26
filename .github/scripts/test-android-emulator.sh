#!/usr/bin/env bash
set -euo pipefail

# End-to-end smoke test of the Android APK on an Android Emulator with synthetic data (P5-01).
# Usage: bash .github/scripts/test-android-emulator.sh <path-to-apk> [package-name] [out-dir]
apk="${1:?Passa il percorso del file APK}"
pkg="${2:-dev.quadra.preview}"
out="${3:-/tmp/quadra-android-e2e}"

mkdir -p "$out"
test -s "$apk"

adb wait-for-device
for _ in $(seq 1 60); do
  [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == "1" ]] && break
  sleep 2
done
adb shell input keyevent 82 || true
adb logcat -c

adb install -r -g "$apk"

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

# Test Android automation draft link on the personal profile first, and verify SQLite persistence across restart.
adb shell am start -W -a android.intent.action.VIEW -d "quadra://draft?merchant=BarTest&amount=4.50&currency=EUR" "$pkg"
sleep 5
adb exec-out screencap -p > "$out/02-draft.png"
adb shell uiautomator dump /sdcard/quadra-ui-draft.xml >/dev/null
adb pull /sdcard/quadra-ui-draft.xml "$out/02-draft.xml" >/dev/null
grep -q 'BarTest' "$out/02-draft.xml"
grep -qE '4,50|4\.50' "$out/02-draft.xml"

adb shell am force-stop "$pkg"
adb shell am start -W -a android.intent.action.VIEW -d "quadra://drafts" "$pkg"
sleep 6
adb shell uiautomator dump /sdcard/quadra-ui-draft-reopen.xml >/dev/null
adb pull /sdcard/quadra-ui-draft-reopen.xml "$out/02-draft-reopen.xml" >/dev/null
grep -q 'BarTest' "$out/02-draft-reopen.xml"
grep -qE '4,50|4\.50' "$out/02-draft-reopen.xml"

# Go back to home and enter the synthetic demo profile — fail explicitly if the welcome button is missing.
adb shell am start -W -a android.intent.action.VIEW -d "quadra://" "$pkg"
sleep 5
adb shell uiautomator dump /sdcard/quadra-ui-home.xml >/dev/null
adb pull /sdcard/quadra-ui-home.xml "$out/03-home.xml" >/dev/null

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
' "$out/03-home.xml")"

if [[ -z "$coords" ]]; then
  cat "$out/03-home.xml" >&2
  printf 'Pulsante "Prova con dati demo" non trovato al lancio su %s.\n' "$pkg" >&2
  exit 1
fi

# shellcheck disable=SC2086
adb shell input tap $coords
sleep 8
adb exec-out screencap -p > "$out/04-demo-home.png"
adb shell uiautomator dump /sdcard/quadra-ui-demo.xml >/dev/null
adb pull /sdcard/quadra-ui-demo.xml "$out/04-demo-home.xml" >/dev/null
grep -qE 'Profilo demo|Categorie|Conti' "$out/04-demo-home.xml"

# Test deep link to new expense (also exercised by P5-03 Android shortcuts and Quick Settings tile).
adb shell am start -W -a android.intent.action.VIEW -d "quadra://movement?kind=expense" "$pkg"
sleep 4
adb exec-out screencap -p > "$out/05-quick-add.png"
adb shell uiautomator dump /sdcard/quadra-ui-add.xml >/dev/null
adb pull /sdcard/quadra-ui-add.xml "$out/05-quick-add.xml" >/dev/null
grep -qE 'Salva spesa|Importo|Nuova spesa' "$out/05-quick-add.xml"

if adb logcat -d | grep -qE "FATAL EXCEPTION|ReactNativeJS.*Error|ANR in ${pkg}"; then
  adb logcat -d | grep -A 20 -E "FATAL EXCEPTION|ReactNativeJS.*Error|ANR in ${pkg}" >&2
  exit 1
fi

printf 'Android E2E verificato su %s (screenshot in %s)\n' "$pkg" "$out"
