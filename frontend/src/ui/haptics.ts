import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import { hapticsEnabled } from './haptics-preference';

const { AndroidHaptics, ImpactFeedbackStyle, NotificationFeedbackType } = Haptics;

/**
 * Android uses the system's own effects (they follow the phone's touch feedback setting), iPhone the feedback
 * generators. Older Android versions lack some effects: the rejected promise is ignored.
 */
function play(ios: () => Promise<void>, android: () => Haptics.AndroidHaptics) {
  if (Platform.OS === 'web') return;
  try {
    if (!hapticsEnabled()) return;
    (Platform.OS === 'android' ? Haptics.performAndroidHapticsAsync(android()) : ios()).catch(() => {});
  } catch {
    // Feedback is never worth a crash.
  }
}

/** Short haptic feedback on iPhone and Android, unless turned off; nothing on the Web. Never throws. */
export const haptic = {
  tap() {
    play(() => Haptics.impactAsync(ImpactFeedbackStyle.Light), () => AndroidHaptics.Context_Click);
  },
  select() {
    play(() => Haptics.selectionAsync(), () => AndroidHaptics.Clock_Tick);
  },
  success() {
    play(() => Haptics.notificationAsync(NotificationFeedbackType.Success), () => AndroidHaptics.Confirm);
  },
  error() {
    play(() => Haptics.notificationAsync(NotificationFeedbackType.Error), () => AndroidHaptics.Reject);
  },
  warning() {
    play(() => Haptics.notificationAsync(NotificationFeedbackType.Warning), () => AndroidHaptics.Long_Press);
  },
  delete() {
    play(() => Haptics.impactAsync(ImpactFeedbackStyle.Medium), () => AndroidHaptics.Reject);
  },
};
