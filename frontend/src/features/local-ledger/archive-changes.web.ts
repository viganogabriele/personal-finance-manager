import { archiveChannel } from './indexed-archive-db';

export function subscribeToArchiveChanges(onChange: () => void) {
  const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(archiveChannel);
  function refreshIfVisible() {
    if (document.visibilityState === 'visible') onChange();
  }

  channel?.addEventListener('message', refreshIfVisible);
  window.addEventListener('focus', refreshIfVisible);
  document.addEventListener('visibilitychange', refreshIfVisible);
  return () => {
    channel?.close();
    window.removeEventListener('focus', refreshIfVisible);
    document.removeEventListener('visibilitychange', refreshIfVisible);
  };
}
