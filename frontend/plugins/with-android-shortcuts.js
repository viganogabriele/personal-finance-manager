// Expo config plugin (P5-03): attaches static launcher shortcuts (Nuova spesa, Nuova entrata)
// defined in modules/android-widgets/android/src/main/res/xml/quadra_shortcuts.xml to MainActivity.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withAndroidShortcuts(config) {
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
};
