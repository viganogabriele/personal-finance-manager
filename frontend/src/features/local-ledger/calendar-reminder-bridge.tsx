import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useLanguage } from '@/i18n/use-language';

import { refreshReminders, remindersAvailable } from './calendar-reminders';

export default function CalendarReminderBridge() {
  const { language } = useLanguage();
  useEffect(() => {
    if (!remindersAvailable) return;
    const refresh = () => { void refreshReminders().catch(() => {}); };
    refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => subscription.remove();
  }, [language]);
  return null;
}
