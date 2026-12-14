/**
 * P3-03 · "Aggiungi spesa" from Siri with every field given saves at once. Only the App Intents bridge can ask for
 * that: it hands the add card a one-time token kept in memory, so a link from outside (quadra://movement?autosave=…)
 * can fill the card but never save by itself.
 */
let current: string | undefined;

export function issueAutosaveToken() {
  current = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return current;
}

/** Whether the card may save by itself; the token works once. */
export function takeAutosaveToken(token: string | undefined) {
  const ok = Boolean(token) && token === current;
  if (ok) current = undefined;
  return ok;
}
