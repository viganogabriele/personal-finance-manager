/**
 * The Web build splits the code of every page and downloads it on the first visit, which delays the first opening of
 * each section by a few hundred milliseconds. Once the app is idle, fetch the code of the pages reached from the
 * sidebar, the tab bar and the account list, so every first visit is as quick as the following ones.
 * The imports are written out because the bundler needs literal paths. Native builds include every page already.
 */
const pages = [
  () => import('@/app/(tabs)/index'),
  () => import('@/app/(tabs)/accounts'),
  () => import('@/app/(tabs)/movements'),
  () => import('@/app/(tabs)/analysis'),
  () => import('@/app/(tabs)/commitments'),
  () => import('@/app/account'),
  () => import('@/app/movement'),
  () => import('@/app/drafts'),
  () => import('@/app/settings'),
];

export function preloadRoutes() {
  const idle = (globalThis as { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => void }).requestIdleCallback;
  const start = () => { for (const load of pages) void load().catch(() => undefined); };
  if (idle) idle(start, { timeout: 2500 });
  else setTimeout(start, 1200);
}
