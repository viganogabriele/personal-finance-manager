/** P3-04 · Quadra's widgets (home screen and Lock Screen). Data come from the app through the App Group. */
/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  type: 'widget',
  name: 'QuadraWidget',
  displayName: 'Quadra',
  deploymentTarget: '17.0',
  entitlements: { 'com.apple.security.application-groups': ['group.io.github.viganogabriele.quadra'] },
};
