import { requireOptionalNativeModule } from 'expo';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const native = Platform.OS === 'android' && !inExpoGo
  ? requireOptionalNativeModule<{ setPrivacyScreenEnabled: (enabled: boolean) => void }>('QuadraAndroidSystem')
  : null;

/** Android: with the lock on, no screenshots and no amounts in the recent apps (module android-system). */
export function setPrivacyScreenEnabled(enabled: boolean) {
  try {
    native?.setPrivacyScreenEnabled(enabled);
  } catch {
    // The lock screen still works without it.
  }
}
