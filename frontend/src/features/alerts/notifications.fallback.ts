// Web and Expo Go: no local notifications; the alerts appear in the "La tua settimana" card.
export const alertNotificationsAvailable = false;
export async function enableAlertNotifications() { return false; }
export async function refreshAlertNotifications() {}
export async function purgeDetailedNotifications() {}
export function subscribeAlertTaps(_open: (href: unknown) => void) { return () => {}; }
