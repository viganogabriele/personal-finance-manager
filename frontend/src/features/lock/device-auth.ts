/** The Web has no Face ID: the lock uses a 6-digit code there (see the store). */
export type DeviceAuthStatus = 'ready' | 'not-enrolled' | 'unavailable';
export const deviceAuthSupported = false;

export async function deviceAuthStatus(): Promise<DeviceAuthStatus> {
  return 'unavailable';
}

export async function authenticateDevice(_prompt: string, _cancel: string): Promise<boolean> {
  return false;
}
