import { useEffect } from 'react';
import { AppState } from 'react-native';

import { refreshReminders, remindersAvailable } from './calendar-reminders';

export default function CalendarReminderBridge() {
  useEffect(() => {
    if (!remindersAvailable) return;
    const refresh = () => { void refreshReminders().catch(() => {}); };
    refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => subscription.remove();
  }, []);
  return null;
}
