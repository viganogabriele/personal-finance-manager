import * as LocalAuthentication from 'expo-local-authentication';

import type { DeviceAuthStatus } from './device-auth';

export type { DeviceAuthStatus } from './device-auth';
export const deviceAuthSupported = true;

/**
 * Face ID or Touch ID with the phone passcode as fallback. Expo Go may not offer Face ID: then iOS asks for the
 * passcode, and Face ID is tried in the development build (P3-01).
 */
export async function deviceAuthStatus(): Promise<DeviceAuthStatus> {
  try {
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    return level === LocalAuthentication.SecurityLevel.NONE ? 'not-enrolled' : 'ready';
  } catch {
    return 'unavailable';
  }
}

export async function authenticateDevice(prompt: string, cancel: string) {
  try {
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: prompt, cancelLabel: cancel, disableDeviceFallback: false });
    return result.success;
  } catch {
    return false;
  }
}
