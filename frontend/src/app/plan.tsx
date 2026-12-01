import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { randomUUID } from 'expo-crypto';
import { Link, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { budgetStatus, cashFlow, referenceTotal, parseMonth, savingsProgress, totalsByCurrency } from '@/domain/ledger/planning';
import { personalCashFlowMovements } from '@/domain/ledger/reimbursements';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { getLocalArchive } from '@/features/local-ledger/database';
import { ecbSource, fetchReferenceQuotes, frankfurterSource } from '@/features/local-ledger/ecb-rate';
import { CurrencyPicker } from '@/features/local-ledger/currency-picker';
import { controls, LedgerAction, LedgerField } from '@/features/local-ledger/ledger-controls';
import { palette, today } from '@/features/local-ledger/presentation';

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
  const { t, formatDelta, dateFormat, decimalSeparator } = useLedgerPresentation();
  const router = useRouter();
  const route = useLocalSearchParams<{ month?: string }>();
  const [state, setState] = useState<State | null>();
  const [month, setMonth] = useState(() => {
    try {
      return route.month ? parseMonth(route.month) : today().slice(0, 7);
    } catch {
      return today().slice(0, 7);
    }
  });
  const [valuationCurrency, setValuationCurrency] = useState<CurrencyCode>('EUR');
  const [budgetAmount, setBudgetAmount] = useState('');
  const [budgetCurrency, setBudgetCurrency] = useState<CurrencyCode>('EUR');
  const [budgetCategory, setBudgetCategory] = useState<string | null>(null);
  const [goalName, setGoalName] = useState('');
  const [goalAmount, setGoalAmount] = useState('');
  const [goalAccountId, setGoalAccountId] = useState('');
  const [expanded, setExpanded] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const operating = useRef(false);
  const goalId = useRef<string | undefined>(undefined);
  const rateRequestedOn = useRef('');

  useFocusEffect(useCallback(() => {
    let active = true;
    void (async () => {
      try {
        const store = await getLocalArchive();
        const data = store ? await load(store) : null;
        if (!active) return;
        setState(data);
        const date = today();
        if (data && rateRequestedOn.current !== date && data.snapshot.accounts.some(account => (
          !account.archived && account.currency !== 'EUR' &&
          !data.planning.quotes.some(quote => quote.currency === account.currency && quote.date === date)
        ))) {
          rateRequestedOn.current = date;
          void fetchReferenceQuotes().then(quotes => data.store.cacheReferenceQuotes(quotes))
            .then(() => data.store.planning()).then(planning => {
              if (active && !operating.current) setState(current => current && { ...current, planning });
            }).catch(() => {
              if (rateRequestedOn.current === date) rateRequestedOn.current = '';
            });
        }
      } catch {
        if (active) setError('Impossibile aprire l’archivio locale.');
      }
    })();
    return () => { active = false; };
  }, []));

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
  const categories = new Map(snapshot?.categories.map(category => [category.id, category.name]));
  const goalAccount = accounts.find(account => account.id === goalAccountId);
  const selectedGoal = planning?.goals.find(goal => goal.id === expanded);
  const quotes = planning?.quotes;
  let gross: ReturnType<typeof cashFlow> | undefined;
  let monthly: ReturnType<typeof cashFlow> | undefined;
  let totals: ReturnType<typeof totalsByCurrency> = [];
  let converted: ReturnType<typeof referenceTotal> = null;
  let totalsOverflow = false;
  try {
    gross = cashFlow(movements, month);
    monthly = cashFlow(snapshot ? personalCashFlowMovements(movements, snapshot.reimbursements) : movements, month);
  } catch {
    // Keep the other panels usable while a month is incomplete or outside the range.
  }
  try {
    if (snapshot) totals = totalsByCurrency(snapshot.accounts, snapshot.balances);
    converted = referenceTotal(totals, quotes, valuationCurrency);
  } catch {
    totalsOverflow = true;
  }

  return (
    <SafeAreaView style={controls.screen}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={controls.content} keyboardShouldPersistTaps="handled">
        <LedgerAction label={t('‹ Home')} onPress={() => router.dismissTo('/')} />
        <Text accessibilityRole="header" style={controls.title}>{t('Analisi e budget')}</Text>
        {state === null && <Text style={controls.secondary}>{t('L’analisi del registro è disponibile nell’app mobile.')}</Text>}
        {error && <Text accessibilityRole="alert" style={controls.warning}>{t(error)}</Text>}
        {planning && (
          <>
            <View style={controls.card}>
              <Text accessibilityRole="header" style={controls.heading}>{t('Entrate e spese')}</Text>
              <LedgerField label={t('Periodo (AAAA-MM)')} value={month} onChangeText={setMonth} />
              {!monthly && <Text style={controls.warning}>{t('Controlla il periodo o gli importi del riepilogo.')}</Text>}
              {gross?.length === 0 && <Text style={controls.secondary}>{t('Nessuna spesa o entrata nel periodo.')}</Text>}
              {gross?.filter(row => row.categoryId === null).map(total => {
                const personal = monthly?.find(row => row.categoryId === null && row.kind === total.kind && row.currency === total.currency);
                return (
                  <View key={`${total.kind}:${total.currency}`}>
                    {total.kind === 'expense' && (
                      <Link href={{ pathname: '/archive', params: { kind: total.kind, currency: total.currency, period: month } }}
                        style={controls.link}>{t('Spesa lorda ·')} {formatDelta(total.amount)}</Link>
                    )}
                    <Link href={{ pathname: '/archive', params: { kind: total.kind, currency: total.currency, period: month, basis: 'personal' } }}
                      style={controls.link}>
                      {total.kind === 'income' ? t('Entrate al netto dei rimborsi') : t('Quota personale')} · {formatDelta(personal?.amount ?? { currency: total.currency, minorUnits: 0 })}
                    </Link>
                    {total.kind === 'expense' && (
                      <Text accessibilityRole="header" style={styles.planName}>{t('Spesa lorda per categoria')} · {total.currency}</Text>
                    )}
                    {gross.filter(row => row.categoryId !== null && row.kind === total.kind && row.currency === total.currency)
                      .map(row => {
                        const personalCategory = monthly?.find(candidate => candidate.categoryId === row.categoryId &&
                          candidate.kind === row.kind && candidate.currency === row.currency)?.amount;
                        const params = { kind: row.kind, currency: row.currency, period: month, category: row.categoryId || 'none' };
                        return (
                          <View key={row.categoryId} style={styles.categoryRow}>
                            {row.kind === 'expense' && (
                              <View aria-hidden style={styles.track}>
                                <View style={[styles.trackFill, { width: `${100 * row.amount.minorUnits / total.amount.minorUnits}%` }]} />
                              </View>
                            )}
                            <Text style={controls.secondary}>{categories.get(row.categoryId ?? '') ?? t('Senza categoria')}</Text>
                            {row.kind === 'expense' && <Link href={{ pathname: '/archive', params }} style={controls.secondary}>
                              {t('Lorda')} {formatDelta(row.amount)}
                            </Link>}
                            <Link href={{ pathname: '/archive', params: { ...params, basis: 'personal' } }} style={controls.secondary}>
                              {row.kind === 'expense' ? t('Personale ') : ''}{formatDelta(personalCategory ?? { currency: row.currency, minorUnits: 0 })}
                            </Link>
                          </View>
                        );
                      })}
                  </View>
                );
              })}
            </View>

            <View style={controls.card}>
              <Text accessibilityRole="header" style={controls.heading}>{t('Saldi per valuta')}</Text>
              {totals.map(total => <Text key={total.currency} style={controls.body}>{formatDelta(total)}</Text>)}
              {totalsOverflow && <Text style={controls.warning}>{t('Un totale supera il limite rappresentabile.')}</Text>}
              {totals.some(total => total.currency !== 'EUR') && (
                <>
                  <Text style={controls.secondary}>{t('Valuta del totale')}</Text>
                  <View style={controls.row}>
                    {[...new Set<CurrencyCode>(['EUR', ...totals.map(total => total.currency)])].map(code => (
                      <LedgerAction key={code} label={code} selected={valuationCurrency === code} onPress={() => setValuationCurrency(code)} />
                    ))}
                  </View>
                </>
              )}
              {!totalsOverflow && converted && (valuationCurrency !== 'EUR' || totals.some(total => total.currency !== 'EUR' && total.minorUnits !== 0)) && (
                <Text style={controls.body}>
                  {valuationCurrency === 'EUR' ? t('Totale indicativo in euro ·') : t('Totale indicativo in {0} ·', valuationCurrency)} {formatDelta(converted)}
                </Text>
              )}
              {!totalsOverflow && !converted && <Text style={controls.warning}>{t('Cambio mancante per almeno una valuta. I saldi restano nelle valute originali.')}</Text>}
              {quotes?.filter(quote => totals.some(total => total.currency === quote.currency)).map(quote => (
                <Link key={quote.currency} href={quote.source === 'ecb' ? ecbSource : frankfurterSource} style={controls.link}>
                  {quote.source === 'ecb' ? 'BCE' : 'Frankfurter'} · {dateFormat.format(new Date(quote.date))}
                  {` · 1 EUR = ${quote.unitsPerEuro.replace('.', decimalSeparator)} ${quote.currency}`}
                </Link>
              ))}
              <LedgerAction label={t('Aggiorna cambi')} disabled={busy} onPress={() => void run(async store => {
                await store.cacheReferenceQuotes(await fetchReferenceQuotes());
              }, t('Aggiornamento cambi non disponibile. I tassi salvati restano utilizzabili.'))} />
            </View>

            <View style={controls.card}>
              <Text accessibilityRole="header" style={controls.heading}>{t('Budget del mese')}</Text>
              <Text style={controls.secondary}>{t('Il limite si applica alla quota personale.')}</Text>
              {planning.budgets.filter(item => item.month === month).map(budget => {
                if (!monthly) return null;
                const { spent, remaining } = budgetStatus(budget, monthly);
                return (
                  <View key={budget.id}>
                    <View style={styles.planInset}>
                      <Text style={styles.planName}>{categories.get(budget.category_id ?? '') ?? t('Tutte le spese')} · {budget.currency}</Text>
                      <View aria-hidden style={styles.track}>
                        <View style={[styles.trackFill, remaining.minorUnits < 0 && styles.overLimit,
                          { width: `${Math.min(100, 100 * spent.minorUnits / budget.limit_minor)}%` }]} />
                      </View>
                      <View style={styles.figures}>
                        <Link href={{ pathname: '/archive', params: { period: month, kind: 'expense', currency: budget.currency,
                          category: budget.category_id ?? undefined, basis: 'personal' } }} style={styles.budgetLink}>
                          {t('Speso')} · {formatDelta(spent)}
                        </Link>
                        <Text style={styles.planCaption}>{t('Limite')} · {formatDelta({ currency: budget.currency, minorUnits: budget.limit_minor })}</Text>
                        <Text style={remaining.minorUnits < 0 ? controls.warning : styles.planCaption}>{t('Residuo')} · {formatDelta(remaining)}</Text>
                      </View>
                    </View>
                    <LedgerAction label={t('Rimuovi limite')} disabled={busy} onPress={() => void run(async store => {
                      await store.deleteBudget(budget.id);
                    }, t('Impossibile rimuovere il limite.'))} />
                  </View>
                );
              })}
              <LedgerField label={t('Limite mensile')} value={budgetAmount} onChangeText={setBudgetAmount} inputMode="decimal" />
              <CurrencyPicker value={budgetCurrency} onChange={setBudgetCurrency} disabled={busy} />
              <View style={controls.row}>
                <LedgerAction label={t('Tutte le spese')} selected={budgetCategory === null} onPress={() => setBudgetCategory(null)} />
                {snapshot?.categories.filter(category => category.type === 'expense').map(category =>
                  <LedgerAction key={category.id} label={category.name} selected={budgetCategory === category.id}
                    onPress={() => setBudgetCategory(category.id)} />)}
              </View>
              <LedgerAction label={t('Salva limite')} disabled={busy} onPress={() => void run(async store => {
                await store.saveBudget(parseMonth(month), parseMoney(budgetAmount.trim().replace(',', '.'), budgetCurrency), budgetCategory);
                setBudgetAmount('');
              }, t('Controlla il mese e inserisci un limite positivo.'))} />
            </View>

            <View style={controls.card}>
              <Text accessibilityRole="header" style={controls.heading}>{t('Obiettivi di risparmio')}</Text>
              {planning.goals.map(goal => {
                const account = snapshot?.accounts.find(item => item.id === goal.account_id);
                if (!account) return null;
                let displayProgress = t('Totale fuori limite');
                let fraction: number | undefined;
                try {
                  const progress = savingsProgress(goal, planning.allocations, movementIndex, account.currency);
                  fraction = progress.minorUnits / goal.target_minor;
                  displayProgress = t('{0} di {1}', formatDelta(progress), formatDelta({ currency: account.currency, minorUnits: goal.target_minor }));
                } catch (error) {
                  if (!(error instanceof RangeError)) throw error;
                }
                return (
                  <Pressable key={goal.id} accessibilityRole="button" accessibilityState={{ expanded: expanded === goal.id }}
                    accessibilityLabel={`${goal.name} · ${displayProgress}`}
                    onPress={() => setExpanded(expanded === goal.id ? undefined : goal.id)} style={styles.planInset}>
                    <View style={styles.figures}>
                      <View style={styles.goalCopy}>
                        <Text style={styles.planName}>{goal.name}</Text>
                        <Text style={styles.planCaption}>{displayProgress}</Text>
                      </View>
                      {fraction !== undefined && <Text aria-hidden style={styles.goalPercent}>{Math.round(fraction * 100)}%</Text>}
                    </View>
                    {fraction !== undefined && <View aria-hidden style={styles.track}>
                      <View style={[styles.trackFill, styles.goalFill, { width: `${Math.min(100, fraction * 100)}%` }]} />
                    </View>}
                  </Pressable>
                );
              })}
              {selectedGoal && (
                <View style={controls.card}>
                  <Text style={controls.body}>{t('Accantona un trasferimento già registrato verso il conto dell’obiettivo.')}</Text>
                  {movements.filter(movement => movement.type === 'transfer' && movement.toAccountId === selectedGoal.account_id)
                    .map(movement => {
                      if (movement.type !== 'transfer') return null;
                      const allocation = planning.allocations.find(item => item.movement_id === movement.id);
                      if (allocation && allocation.goal_id !== selectedGoal.id) return null;
                      return (
                        <View key={movement.id}>
                          <Link href={{ pathname: '/archive', params: { entry: movement.id } }} style={controls.link}>
                            {dateFormat.format(new Date(movement.date))} · {formatDelta(movement.toAmount)}{movement.note ? ` · ${movement.note}` : ''}
                          </Link>
                          <LedgerAction label={allocation ? t('Rimuovi accantonamento') : t('Accantona')} disabled={busy} onPress={() => void run(async store => {
                            await store.setSavingsAllocation(selectedGoal.id, movement.id, !allocation);
                          }, t('Impossibile modificare l’accantonamento.'))} />
                        </View>
                      );
                    })}
                </View>
              )}
              <LedgerField label={t('Nome obiettivo')} value={goalName} onChangeText={setGoalName} />
              <LedgerField label={goalAccount ? t('Traguardo · {0}', goalAccount.currency) : t('Traguardo')} value={goalAmount}
                onChangeText={setGoalAmount} inputMode="decimal" />
              <Text style={controls.secondary}>{t('Conto di destinazione')}</Text>
              <View style={controls.row}>
                {accounts.map(account => <LedgerAction key={account.id} selected={goalAccountId === account.id}
                  label={`${account.name} · ${account.currency}`} onPress={() => setGoalAccountId(account.id)} />)}
              </View>
              <LedgerAction label={t('Crea obiettivo')} disabled={busy || !goalAccount} onPress={() => void run(async store => {
                if (!goalAccount) return;
                goalId.current ??= randomUUID();
                await store.saveSavingsGoal(goalId.current, goalName, goalAccount.id,
                  parseMoney(goalAmount.trim().replace(',', '.'), goalAccount.currency));
                goalId.current = undefined;
                setGoalName('');
                setGoalAmount('');
              }, t('Inserisci un nome e un traguardo positivo.'))} />
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  categoryRow: { gap: 5, marginTop: 10 },
  planInset: { backgroundColor: '#101010', borderRadius: 13, padding: 12, gap: 8 },
  planName: { color: palette.text, fontSize: 15, fontWeight: '700' },
  planCaption: { color: palette.secondary, fontSize: 13 },
  figures: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  budgetLink: { color: palette.lavender, fontSize: 13, paddingVertical: 11 },
  track: { height: 7, backgroundColor: '#34312e', overflow: 'hidden', borderRadius: 6 },
  trackFill: { backgroundColor: palette.accent, height: '100%', borderRadius: 6 },
  overLimit: { backgroundColor: '#ef746d' },
  goalCopy: { flexShrink: 1, gap: 3 },
  goalPercent: { color: '#aecaed', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  goalFill: { backgroundColor: '#7797c9' },
});
