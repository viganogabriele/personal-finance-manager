const key = 'quadra-demo-initialized';
export async function readDemoStatus() {
  return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
}
export async function writeDemoStatus(value: string) {
  window.localStorage.setItem(key, value);
}
