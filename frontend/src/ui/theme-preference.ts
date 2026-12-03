import { reloadAppAsync } from 'expo';
import { Storage } from 'expo-sqlite/kv-store';
import { useEffect } from 'react';
import { Appearance } from 'react-native';

import { scheme, systemScheme, themePreference, themePreferenceKey } from './theme';
import type { ThemePreference } from './theme';

/**
 * The theme is a setting of this device, not of the ledger: it is not in the backup or the sync, and the demo profile
 * shares it. Styles are built once at start, so a change reloads the app (the archive is on disk, nothing is lost).
 */
export function saveThemePreference(value: ThemePreference) {
  if (value === themePreference) return;
  Storage.setItemSync(themePreferenceKey, value);
  void reloadAppAsync('theme');
}

/** Keeps the system chrome (status bar, keyboard, sheets) in the app's scheme and follows the system in "Automatico". */
export function useSystemAppearance() {
  useEffect(() => {
    Appearance.setColorScheme(themePreference === 'auto' ? 'unspecified' : scheme);
    if (themePreference !== 'auto') return;
    const subscription = Appearance.addChangeListener(() => {
      if (systemScheme() !== scheme) void reloadAppAsync('theme');
    });
    return () => subscription.remove();
  }, []);
}
