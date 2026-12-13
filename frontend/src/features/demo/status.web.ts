import { demoVersion } from './version';

const key = 'quadra-demo-initialized';
const sessionKey = 'quadra-demo-active';

export async function readDemoStatus() {
  return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
}
export async function writeDemoStatus(value: string) {
  window.localStorage.setItem(key, value);
}

export function withDemoLock<T>(work: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request('quadra-demo-setup', work) : work();
}

export function resumeDemo() {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(sessionKey) === '1' &&
      window.localStorage.getItem(key) === demoVersion;
  } catch {
    return false;
  }
}

export function rememberDemo(active: boolean) {
  try {
    if (active) window.sessionStorage.setItem(sessionKey, '1');
    else window.sessionStorage.removeItem(sessionKey);
  } catch {
    // The demo still works in memory when session storage is disabled.
  }
}
