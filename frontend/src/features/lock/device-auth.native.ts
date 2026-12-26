import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

import type { DeviceAuthKind, DeviceAuthStatus } from './device-auth';

export type { DeviceAuthKind, DeviceAuthStatus } from './device-auth';
export const deviceAuthSupported = true;

/** iPhone has Face ID or Touch ID; many Android phones have both, and the fingerprint is the usual one there. */
export async function deviceAuthKind(): Promise<DeviceAuthKind> {
  try {
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    const face = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
    const fingerprint = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);
    if (Platform.OS === 'android') return fingerprint ? 'fingerprint' : face ? 'face' : 'passcode';
    return face ? 'face' : fingerprint ? 'fingerprint' : 'passcode';
  } catch {
    return 'passcode';
  }
}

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
