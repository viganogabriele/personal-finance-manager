import { useEffect, useSyncExternalStore } from 'react';

import { loadLanguage, saveLanguage } from './locale-storage';
import { translate } from './messages';
import type { Language } from './messages';

const initialLanguage: Language = 'it';
const subscribers = new Set<() => void>();
let current: Language = initialLanguage;
let restoring: Promise<void> | undefined;
let write = Promise.resolve();
let selection = 0;

function publish(language: Language) {
  if (typeof document !== 'undefined') document.documentElement.lang = language;
  if (current === language) return;
  current = language;
  for (const listener of subscribers) listener();
}

function subscribe(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}

function getLanguage() {
  return current;
}

function serverLanguage(): Language {
  return initialLanguage;
}

export function changeLanguage(language: Language) {
  selection += 1;
  publish(language);
  write = write.then(() => saveLanguage(language)).catch(() => {
    // Keep the choice for the current session when persistence is unavailable.
  });
}

function restoreLanguage() {
  const priorSelection = selection;
  restoring ??= loadLanguage().then(saved => {
    if (selection === priorSelection && priorSelection === 0) publish(saved === 'en' ? 'en' : initialLanguage);
  }).catch(() => {
    // A blocked or unavailable store leaves the default language in place.
  });
}

const translators = {
  it: (message: string, ...values: (string | number)[]) => translate('it', message, ...values),
  en: (message: string, ...values: (string | number)[]) => translate('en', message, ...values),
};

export function useLanguage() {
  const language = useSyncExternalStore<Language>(subscribe, getLanguage, serverLanguage);
  useEffect(restoreLanguage, []);
  return { language, t: translators[language] };
}
