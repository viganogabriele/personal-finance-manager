// Expo config plugin: Quadra appears in Android's share sheet for a text or a picture. The intents are read by
// modules/android-system.
const { withAndroidManifest } = require('expo/config-plugins');

const shareTypes = ['text/plain', 'image/*'];

const named = (items, name) => items?.some(item => item.$?.['android:name'] === name);

function addShareIntentFilters(manifest) {
  const app = manifest.manifest.application?.[0];
  if (app) {
    app.$ = app.$ ?? {};
    app.$['android:allowBackup'] = 'false';
  }
  const main = app?.activity?.find(activity => activity.$?.['android:name'] === '.MainActivity');
  if (!main) return manifest;
  main['intent-filter'] = main['intent-filter'] ?? [];
  for (const type of shareTypes) {
    const exists = main['intent-filter'].some(filter => named(filter.action, 'android.intent.action.SEND')
      && filter.data?.some(data => data.$?.['android:mimeType'] === type));
    if (!exists) {
      main['intent-filter'].push({
        action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
        category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        data: [{ $: { 'android:mimeType': type } }],
      });
    }
  }
  return manifest;
}

module.exports = function withAndroidSystem(config) {
  return withAndroidManifest(config, mod => {
    mod.modResults = addShareIntentFilters(mod.modResults);
    return mod;
  });
};

module.exports.addShareIntentFilters = addShareIntentFilters;
