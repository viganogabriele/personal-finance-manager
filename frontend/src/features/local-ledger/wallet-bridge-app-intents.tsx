import { getPendingInvocationsAsync, removePendingInvocationAsync, setEntityCatalogAsync, useAppIntents } from 'expo-app-intents';
import type { AppIntentInvocation } from 'expo-app-intents';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { AppState, DeviceEventEmitter } from 'react-native';

import { issueAutosaveToken } from '@/features/intents/autosave';
import { addExpenseParams, intentCatalogs } from '@/features/intents/catalog';
import { getLock, subscribeLock } from '@/features/lock/store';
import { useLanguage } from '@/i18n/use-language';

import { getArchiveForProfile } from './database';
import { today } from './presentation';
import { receiveWalletDrafts, walletDraftIntent, walletDraftsUpdated } from './wallet-intake';

const addExpenseIntent = 'quadra.add-expense';
const addIncomeIntent = 'quadra.add-income';

async function receive(invocations: AppIntentInvocation[]) {
  if (!invocations.some(invocation => invocation.name === walletDraftIntent)) return;
  const archive = await getArchiveForProfile('personal');
  if (!archive) return;
  const result = await receiveWalletDrafts(invocations, draft => archive.captureDraft(draft), removePendingInvocationAsync);
  if (result.received > 0) DeviceEventEmitter.emit(walletDraftsUpdated);
}

/** Invocations already turned into a card in this run: the live delivery and a re-read of the queue never open it twice. */
const opened = new Set<string>();

/** The add card can open only once Quadra is unlocked: before the first unlock no screen exists to navigate to. */
function ready() {
  const lock = getLock();
  return !lock.active || (lock.opened && !lock.locked);
}

/**
 * "Aggiungi spesa" and "Aggiungi entrata" (P3-03): opens the add card, filled; with amount, category and account it
 * saves at once. While Quadra is locked the invocation waits in the queue, and it leaves the queue only after the card opened.
 */
async function openExpenses(invocations: readonly AppIntentInvocation[]) {
  if (!ready()) return;
  for (const invocation of invocations) {
    if ((invocation.name !== addExpenseIntent && invocation.name !== addIncomeIntent) || opened.has(invocation.id)) continue;
    opened.add(invocation.id);
    const { amount, categoryId, accountId, note } = addExpenseParams(invocation.params);
    router.push({ pathname: '/movement', params: {
      kind: invocation.name === addIncomeIntent ? 'income' : 'expense',
      ...(amount !== undefined ? { amount: String(amount) } : {}), ...(categoryId ? { categoryId } : {}),
      ...(accountId ? { account: accountId } : {}), ...(note ? { note } : {}),
      // Everything given: saved at once, with "Annulla" in the toast. The token keeps that power to this bridge.
      ...(amount !== undefined && categoryId && accountId ? { autosave: issueAutosaveToken() } : {}),
    } });
    await removePendingInvocationAsync(invocation.id).catch(() => {});
  }
}

/**
 * Wallet drafts (P3-02) and the Shortcuts/Siri actions (P3-03): receives what the intents queued, opens the add card
 * for "Aggiungi spesa" or "Aggiungi entrata" (behind the app lock, which covers every screen) and keeps the catalogs Siri reads up to date.
 */
export default function AppIntentsWalletBridge() {
  const { language } = useLanguage();

  useAppIntents(async (pending, recent) => {
    const invocations = recent && !pending.some(invocation => invocation.id === recent.id) ? [...pending, recent] : pending;
    try {
      await receive(invocations);
      await openExpenses(invocations);
    } catch {
      // Initialization can be retried on the next foreground delivery.
    }
  });

  useEffect(() => {
    const drain = () => void getPendingInvocationsAsync().then(async invocations => {
      await receive(invocations);
      await openExpenses(invocations);
    }).catch(() => {});
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') drain(); });
    // An "Aggiungi spesa" that arrived while Quadra was locked opens right after the unlock.
    let wasReady = ready();
    const lock = subscribeLock(() => {
      const now = ready();
      if (now && !wasReady) drain();
      wasReady = now;
    });
    return () => { subscription.remove(); lock(); };
  }, []);

  // Catalogs for Siri: at start, when the app comes back, after every save, when the lock or the language changes.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const publish = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void (async () => {
        const archive = await getArchiveForProfile('personal');
        if (!archive || !active) return;
        const snapshot = await archive.snapshot();
        const catalogs = intentCatalogs({
          accounts: snapshot.accounts, balances: snapshot.balances, categories: snapshot.categories,
          movements: snapshot.entries.map(entry => entry.movement), reimbursements: snapshot.reimbursements,
          preferredCurrency: snapshot.preferences.primary_currency, today: today(), language, locked: getLock().active,
        });
        await setEntityCatalogAsync('account', catalogs.account);
        await setEntityCatalogAsync('category', catalogs.category);
        await setEntityCatalogAsync('incomeCategory', catalogs.incomeCategory);
        await setEntityCatalogAsync('summary', catalogs.summary);
      })().catch(() => {}), 800);
    };
    publish();
    const appState = AppState.addEventListener('change', state => { if (state === 'active') publish(); });
    const lock = subscribeLock(publish);
    let commits: (() => void) | undefined;
    void getArchiveForProfile('personal').then(archive => { if (active && archive) commits = archive.onCommit(publish); }).catch(() => {});
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      appState.remove();
      lock();
      commits?.();
    };
  }, [language]);
  return null;
}
