import Storage from 'expo-sqlite/kv-store';

const key = 'quadra-demo-initialized';
export const readDemoStatus = () => Storage.getItem(key);
export const writeDemoStatus = (value: string) => Storage.setItem(key, value);

export const withDemoLock = <T>(work: () => Promise<T>) => work();
export const resumeDemo = () => false;
export const rememberDemo = (_active: boolean) => {};
