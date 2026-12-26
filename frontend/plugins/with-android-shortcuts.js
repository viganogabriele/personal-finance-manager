// Expo config plugin (P5-03): static launcher shortcuts (Nuova spesa, Nuova entrata, Scansiona scontrino) attached to
// MainActivity.
// The shortcuts XML is written here, not shipped in the module, because each intent must name the app's package
// and MainActivity (android:targetPackage / android:targetClass), and the package changes between the preview APK
// (dev.quadra.preview) and the release one. Labels and icons come from modules/android-widgets and modules/android-system (res/).
const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const shortcuts = [
  { id: 'new_expense', label: '@string/quadra_shortcut_expense', icon: '@drawable/ic_shortcut_expense', data: 'quadra://movement?kind=expense' },
  { id: 'new_income', label: '@string/quadra_shortcut_income', icon: '@drawable/ic_shortcut_income', data: 'quadra://movement?kind=income' },
  { id: 'scan_receipt', label: '@string/quadra_shortcut_receipt', icon: '@drawable/ic_shortcut_receipt', data: 'quadra://receipt' },
];

function shortcutsXml(androidPackage) {
  const items = shortcuts.map(shortcut => `  <shortcut
    android:shortcutId="${shortcut.id}"
    android:enabled="true"
    android:icon="${shortcut.icon}"
    android:shortcutShortLabel="${shortcut.label}"
    android:shortcutLongLabel="${shortcut.label}">
    <intent
      android:action="android.intent.action.VIEW"
      android:data="${shortcut.data}"
      android:targetPackage="${androidPackage}"
      android:targetClass="${androidPackage}.MainActivity" />
  </shortcut>`);
  return `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
${items.join('\n')}
</shortcuts>
`;
}

function withShortcutsResource(config) {
  return withDangerousMod(config, ['android', async mod => {
    const androidPackage = mod.android?.package;
    if (!androidPackage || !/^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/.test(androidPackage)) {
      throw new Error('with-android-shortcuts: expo.android.package mancante o non valido');
    }
    const dir = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'quadra_shortcuts.xml'), shortcutsXml(androidPackage));
    return mod;
  }]);
}

function withShortcutsMetaData(config) {
  return withAndroidManifest(config, mod => {
    const app = mod.modResults.manifest.application?.[0];
    const main = app?.activity?.find(activity => activity.$?.['android:name'] === '.MainActivity');
    if (main) {
      main['meta-data'] = main['meta-data'] ?? [];
      const exists = main['meta-data'].some(item => item.$?.['android:name'] === 'android.app.shortcuts');
      if (!exists) {
        main['meta-data'].push({
          $: {
            'android:name': 'android.app.shortcuts',
            'android:resource': '@xml/quadra_shortcuts',
          },
        });
      }
    }
    return mod;
  });
}

module.exports = function withAndroidShortcuts(config) {
  return withShortcutsMetaData(withShortcutsResource(config));
};

module.exports.shortcutsXml = shortcutsXml;
