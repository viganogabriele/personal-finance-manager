import { useValuationCurrency } from '@/features/local-ledger/use-valuation-currency';
import { subscribeToArchiveChanges } from '@/features/local-ledger/archive-changes';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { randomUUID } from 'expo-crypto';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import { parseReferenceQuote, referenceTotal, totalsByCurrency, savingsProgress } from '@/domain/ledger/planning';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { getLocalArchive } from '@/features/local-ledger/database';
import { ecbSource, fetchReferenceQuotes, frankfurterSource } from '@/features/local-ledger/ecb-rate';
import { categoryAppearance } from '@/features/categories/appearance';
import { accountOptions, currencyOptions } from '@/features/pickers/options';
import { SelectField } from '@/ui/picker';
import { Ring } from '@/ui/charts';
import { Amount, ArchiveStatus, Button, Card, CardHeader, Columns, EmptyState, Field, IconButton, Inset, LoadingState, PageHeader, Screen, useLayout } from '@/ui/components';
import { normalizeAmountInput, shortDate } from '@/ui/format';
import { color, font, type as typography } from '@/ui/theme';

type State = {
  store: LedgerArchive;
  snapshot: Awaited<ReturnType<LedgerArchive['snapshot']>>;
  planning: Awaited<ReturnType<LedgerArchive['planning']>>;
};

async function load(store: LedgerArchive): Promise<State> {
  const snapshot = await store.snapshot();
  const planning = await store.planning();
  return { store, snapshot, planning };
}

export default function PlanScreen() {
  const { t, decimalSeparator, language } = useLedgerPresentation();
  const router = useRouter();
  const { desktop } = useLayout();
  const [state, setState] = useState<State | null>();
  const [valuationCurrency, setValuationCurrency] = useValuationCurrency();
  const [goalName, setGoalName] = useState('');
  const [goalAmount, setGoalAmount] = useState('');
  const [goalAccountId, setGoalAccountId] = useState('');
  const [expanded, setExpanded] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [openFailed, setOpenFailed] = useState(false);
  /** Bumped by "Riprova" when the archive could not be opened. */
  const [attempt, setAttempt] = useState(0);
  const operating = useRef(false);
  const goalId = useRef<string | undefined>(undefined);

  useFocusEffect(useCallback(() => {
    let active = true;
    async function read() {
      try {
        const store = await getLocalArchive();
        const data = store ? await load(store) : null;
        if (!active) return;
        setState(data);
        setOpenFailed(false);
      } catch {
        if (active) setOpenFailed(true);
      }
    }
    void read();
    const stop = subscribeToArchiveChanges(() => void read());
    return () => { active = false; stop(); };
    // "Riprova" bumps attempt to open the archive again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]));

  async function run(work: (store: LedgerArchive) => Promise<void>, failure: string) {
    if (!state || operating.current) return;
    operating.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await work(state.store);
      setState(await load(state.store));
    } catch {
      setError(failure);
    } finally {
      operating.current = false;
      setBusy(false);
    }
  }

  const snapshot = state?.snapshot;
  const planning = state?.planning;
  const entries = snapshot?.entries ?? [];
  const movements = entries.map(entry => entry.movement);
  const movementIndex = new Map(movements.map(movement => [movement.id, movement]));
  const accounts = snapshot?.accounts.filter(account => !account.archived) ?? [];
  const goalAccount = accounts.find(account => account.id === goalAccountId);
  const totals = snapshot ? totalsByCurrency(snapshot.accounts, snapshot.balances) : [];
  const quotes = [...(planning?.quotes ?? [])];
  // A currency subtotal can use a manual quote when all its accounts agree on that rate.
  for (const { currency } of totals) {
    if (currency === 'EUR' || quotes.some(quote => quote.currency === currency)) continue;
    const ids = new Set(accounts.filter(account => account.currency === currency).map(account => account.id));
    const rates = snapshot?.manualRates.filter(rate => ids.has(rate.account_id)) ?? [];
    const [rate] = rates;
    if (rate && ids.size === rates.length && rates.every(item => item.units_per_eur === rate.units_per_eur)) {
      quotes.push(parseReferenceQuote(rate.date, currency, rate.units_per_eur, 'manual'));
    }
  }
  const converted = referenceTotal(totals, quotes, valuationCurrency);

  const goalsCard = planning && (
    <Card>
      <CardHeader icon="target" title={t('Obiettivi di risparmio')} />
      {planning.goals.length === 0 && <Text style={typography.caption}>{t('Metti da parte per qualcosa: scegli un traguardo e il conto dove accantoni.')}</Text>}
      {planning.goals.map(goal => {
        const account = snapshot?.accounts.find(item => item.id === goal.account_id);
        if (!account) return null;
        let progress: Money | undefined;
        try {
          progress = savingsProgress(goal, planning.allocations, movementIndex, account.currency);
        } catch (error) {
          if (!(error instanceof RangeError)) throw error;
        }
        const fraction = progress ? progress.minorUnits / goal.target_minor : 0;
        const look = categoryAppearance(goal.name);
        return (
          <View key={goal.id} style={{ gap: 8 }}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: expanded === goal.id }} accessibilityLabel={goal.name}
              onPress={() => setExpanded(expanded === goal.id ? undefined : goal.id)} style={styles.goal}>
              <Ring value={fraction} tint={look.color} size={48}>
                <Text style={styles.ringText}>{Math.round(fraction * 100)}%</Text>
              </Ring>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={typography.bodyStrong} numberOfLines={1}>{goal.name}</Text>
                <Text style={typography.caption}>{account.name}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                {progress ? <Amount value={progress} /> : <Text style={typography.caption}>{t('Totale fuori limite')}</Text>}
                <Amount value={{ currency: account.currency, minorUnits: goal.target_minor }} size={12} style={{ color: color.textSecondary }} />
              </View>
            </Pressable>
            {expanded === goal.id && (
              <View style={styles.inner}>
                <Text style={typography.caption}>{t('Accantona un trasferimento già registrato verso il conto dell’obiettivo.')}</Text>
                {movements.filter(movement => movement.type === 'transfer' && movement.toAccountId === goal.account_id).map(movement => {
                  if (movement.type !== 'transfer') return null;
                  const allocation = planning.allocations.find(item => item.movement_id === movement.id);
                  if (allocation && allocation.goal_id !== goal.id) return null;
                  return (
                    <View key={movement.id} style={styles.allocation}>
                      <View style={{ flex: 1 }}>
                        <Amount value={movement.toAmount} />
                        <Text style={typography.caption}>{shortDate(movement.date, language)}{movement.note ? `, ${movement.note}` : ''}</Text>
                      </View>
                      <Button label={allocation ? t('Rimuovi accantonamento') : t('Accantona')} variant={allocation ? 'ghost' : 'secondary'} compact disabled={busy}
                        onPress={() => void run(async store => {
                          await store.setSavingsAllocation(goal.id, movement.id, !allocation);
                        }, t('Impossibile modificare l’accantonamento.'))} />
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
      <View style={styles.inner}>
        <Text style={typography.cardTitle}>{t('Nuovo obiettivo')}</Text>
        <Field label={t('Nome obiettivo')} value={goalName} onChangeText={setGoalName} placeholder={t('Es. Vacanza, Fondo emergenze')} />
        <Field label={goalAccount ? t('Traguardo in {0}', goalAccount.currency) : t('Traguardo')} value={goalAmount}
          onChangeText={setGoalAmount} inputMode="decimal" placeholder="0" />
        <SelectField label={t('Conto di destinazione')} value={goalAccountId} placeholder={t('Scegli un conto')} onChange={setGoalAccountId}
          options={accountOptions(accounts)} />
        <Button label={t('Crea obiettivo')} variant="light" compact fit disabled={busy || !goalAccount || !goalName.trim() || !goalAmount.trim()}
          onPress={() => void run(async store => {
            if (!goalAccount) return;
            goalId.current ??= randomUUID();
            await store.saveSavingsGoal(goalId.current, goalName, goalAccount.id,
              parseMoney(normalizeAmountInput(goalAmount, language, goalAccount.currency), goalAccount.currency));
            goalId.current = undefined;
            setGoalName('');
            setGoalAmount('');
          }, t('Inserisci un nome e un traguardo positivo.'))} />
      </View>
    </Card>
  );

  const ratesCard = planning && (
    <Card>
      <CardHeader icon="money" title={t('Valute e cambi')} />
      {totals.length > 0 ? (
        <Inset style={{ gap: 6 }}>
          {totals.map(total => <Amount key={total.currency} value={total} size={total.currency === valuationCurrency ? 24 : 15}
            style={total.currency === valuationCurrency ? undefined : { color: color.textSecondary }} />)}
        </Inset>
      ) : <Text style={typography.caption}>{t('I saldi compaiono qui quando aggiungi un conto.')}</Text>}
      {totals.length > 1 && (
        <>
          <SelectField label={t('Mostra il totale in')} value={valuationCurrency} onChange={code => setValuationCurrency(code as CurrencyCode)}
            options={currencyOptions(language, { only: [...new Set(['EUR', ...totals.map(total => total.currency)])] })} />
        </>
      )}
      {converted && (valuationCurrency !== 'EUR' || totals.some(total => total.currency !== 'EUR' && total.minorUnits !== 0n)) && (
        <View style={styles.allocation}>
          <Text style={[typography.caption, { flex: 1 }]}>
            {valuationCurrency === 'EUR' ? t('Totale indicativo in euro') : t('Totale indicativo in {0}', valuationCurrency)}
          </Text>
          <Amount value={converted} size={17} />
        </View>
      )}
      {!converted && <Text style={[typography.caption, { color: color.warning }]}>{t('Cambio mancante per almeno una valuta. I saldi restano nelle valute originali.')}</Text>}
      {quotes.filter(quote => totals.some(total => total.currency === quote.currency)).map(quote => {
        const source = quote.source === 'manual' ? t('Cambio manuale') : quote.source === 'ecb' ? 'BCE' : 'Frankfurter';
        const label = t('{0} del {1}: 1 EUR = {2} {3}', source, shortDate(quote.date, language), quote.unitsPerEuro.replace('.', decimalSeparator), quote.currency);
        return quote.source === 'manual' ? <Text key={quote.currency} style={typography.caption}>{label}</Text> : (
          <Link key={quote.currency} href={quote.source === 'ecb' ? ecbSource : frankfurterSource} style={styles.quote}>{label}</Link>
        );
      })}
      <Button label={t('Aggiorna cambi')} icon="sync" variant="secondary" compact fit disabled={busy} onPress={() => void run(async store => {
        await store.cacheReferenceQuotes(await fetchReferenceQuotes());
      }, t('Aggiornamento cambi non disponibile. I tassi salvati restano utilizzabili.'))} />
    </Card>
  );

  return (
    <Screen tabBar={false} maxWidth={1000}>
      <PageHeader title={t('Obiettivi e valute')} subtitle={t('Traguardi di risparmio e saldi per valuta')}
        back={() => (router.canGoBack() ? router.back() : router.replace('/settings'))}
        actions={desktop ? <Button label={t('Budget')} icon="chart" variant="secondary" compact href="/analysis" />
          : <IconButton icon="chart" label={t('Budget')} href="/analysis" />} />
      {state === undefined && (openFailed
        ? <ArchiveStatus status="error" onRetry={() => { setOpenFailed(false); setAttempt(value => value + 1); }} />
        : <LoadingState />)}
      {state === null && <Card><EmptyState icon="target" title={t('L’archivio locale non è disponibile in questo browser. Apri Quadra in HTTPS o da localhost.')} /></Card>}
      {!!error && <Text accessibilityRole="alert" style={{ color: color.negative }}>{t(error)}</Text>}
      {planning && <Columns ratios={[1.2, 1]}>{[<View key="l">{goalsCard}</View>, <View key="r">{ratesCard}</View>]}</Columns>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  goal: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, backgroundColor: color.surfaceRaised },
  ringText: { fontFamily: font.semibold, fontSize: 11, color: color.text },
  // A section of the card under a divider, not a card inside the card (AUDIT OBV-01).
  inner: { gap: 10, paddingTop: 14, borderTopWidth: 1, borderTopColor: color.border },
  allocation: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  quote: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary },
});
