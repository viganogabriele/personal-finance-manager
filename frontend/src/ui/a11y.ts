import { Platform } from 'react-native';

/**
 * The "selected" state of a pressable option (a day, a month, a picker row). On the Web a button takes `aria-pressed`
 * (`aria-selected` is not valid on role="button", WCAG 4.1.2); React Native ignores `aria-pressed`, so on the phone
 * VoiceOver and TalkBack get `aria-selected` and still announce "selected" (P6-03).
 */
export function selectedProps(selected: boolean) {
  return Platform.OS === 'web' ? { 'aria-pressed': selected } : { 'aria-selected': selected };
}
