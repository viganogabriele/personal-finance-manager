import { useEffect } from 'react';

import { scheme, systemScheme, themePreference, themePreferenceKey } from './theme';
import type { ThemePreference } from './theme';

/** Web: the preference lives in this browser; styles are built once at start, so a change reloads the page. */
export function saveThemePreference(value: ThemePreference) {
  if (value === themePreference) return;
  try {
    window.localStorage.setItem(themePreferenceKey, value);
  } catch {
    return;
  }
  window.location.reload();
}

/** Follows the browser's light/dark setting while the preference is "Automatico". */
export function useSystemAppearance() {
  useEffect(() => {
    document.documentElement.style.colorScheme = scheme;
    if (themePreference !== 'auto' || !window.matchMedia) return;
    const query = window.matchMedia('(prefers-color-scheme: light)');
    // A page that is being left must not reload: that would cancel the navigation (and browsers re-evaluate the
    // media query while switching documents). Changes in the first moments after opening are ignored for the same reason.
    const opened = Date.now();
    let leaving = false;
    const onLeave = () => { leaving = true; };
    const onChange = () => {
      if (leaving || Date.now() - opened < 1500 || document.visibilityState !== 'visible') return;
      if (systemScheme() !== scheme) window.location.reload();
    };
    query.addEventListener('change', onChange);
    window.addEventListener('beforeunload', onLeave);
    window.addEventListener('pagehide', onLeave);
    return () => {
      query.removeEventListener('change', onChange);
      window.removeEventListener('beforeunload', onLeave);
      window.removeEventListener('pagehide', onLeave);
    };
  }, []);
}
