/** The Web has no Face ID: the lock uses a 6-digit code there (see the store). */
export type DeviceAuthStatus = 'ready' | 'not-enrolled' | 'unavailable';
/** What the phone unlocks with, to show the matching icon. */
export type DeviceAuthKind = 'face' | 'fingerprint' | 'passcode';
export const deviceAuthSupported = false;

export async function deviceAuthKind(): Promise<DeviceAuthKind> {
  return 'passcode';
}

export async function deviceAuthStatus(): Promise<DeviceAuthStatus> {
  return 'unavailable';
}

export async function authenticateDevice(_prompt: string, _cancel: string): Promise<boolean> {
  return false;
}
