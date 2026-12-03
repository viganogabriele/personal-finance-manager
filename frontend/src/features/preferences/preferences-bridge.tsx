import { useEffect } from 'react';

import { getLocalArchive } from '@/features/local-ledger/database';
import { subscribeToArchiveChanges } from '@/features/local-ledger/archive-changes';
import { setValuationCurrency } from '@/features/local-ledger/use-valuation-currency';
import { setInvestmentsEnabled } from '@/features/preferences/use-investments';

/** Applies the saved "Valuta principale" when the app opens, and again after a restore or sync changes it. */
export default function PreferencesBridge() {
  useEffect(() => {
    let active = true;
    async function apply() {
      try {
        const archive = await getLocalArchive();
        const preferences = await archive?.loadPreferences();
        if (!active) return;
        setValuationCurrency((preferences?.primary_currency ?? 'EUR') as Parameters<typeof setValuationCurrency>[0]);
        setInvestmentsEnabled(preferences?.investments_enabled === '1');
      } catch {
        // The preference is optional: totals keep using euros when the archive is unavailable.
      }
    }
    void apply();
    const stop = subscribeToArchiveChanges(() => void apply());
    return () => { active = false; stop(); };
  }, []);
  return null;
}
