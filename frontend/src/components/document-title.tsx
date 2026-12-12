import { usePathname } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { useLanguage } from '@/i18n/use-language';
import { sectionForPath } from '@/ui/navigation/sections';

/** The browser tab and screen readers name the page ("Movimenti · Quadra", P6-03); nothing to do on the phone. */
export function DocumentTitle() {
  const { t } = useLanguage();
  const path = usePathname();
  const section = sectionForPath(path);
  const label = section ? t(section.label) : undefined;
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.title = label ? `${label} · Quadra` : 'Quadra';
  }, [label]);
  return null;
}
