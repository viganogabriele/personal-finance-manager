import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { LedgerAccount } from '@/domain/ledger/ledger';
import { currencyDecimals } from '@/domain/ledger/money';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import { accountAppearance } from '@/features/insights/rows';
import { flowTotals, inPeriod, monthPeriod } from '@/features/insights/summary';
import { accountBalanceHistory } from '@/features/local-ledger/account-balance-history';
import { AccountEditor, type Kind } from '@/features/local-ledger/account-editor';
import { today } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useValuationCurrency } from '@/features/local-ledger/use-valuation-currency';
import { useLanguage } from '@/i18n/use-language';
import {
  ArchiveStatus, Amount, Button, Card, CardHeader, EmptyState, IconButton, ListRow, PageHeader, Screen, Skeleton, useLayout,
} from '@/ui/components';
import { formatAmount, formatCompact, monthLabel, shiftDay, shiftMonth, shortDate } from '@/ui/format';
import { Icon, type IconName } from '@/ui/icon';
import { color, elevation, font, radius, space, type, withAlpha } from '@/ui/theme';

import { AccountPanel } from './account-detail';
import { AssetsSwitch } from './assets-switch';
import { useInvestmentsEnabled } from '@/features/preferences/use-investments';
import { isInvestmentAccount } from '@/domain/ledger/investments';
import { BalanceArea, Sparkline } from './balance-chart';
import { GradientKpi, kpiText } from './gradient-kpi';
import { accountKind, convertedBalance, kindGroups, kindLabels, netWorth, type AccountKind } from './totals';

const starters: { kind: Kind; name: string; icon: IconName; tint: string }[] = [
  { kind: 'cash', name: 'Contanti', icon: 'money', tint: color.positive },
  { kind: 'bank', name: 'Conto corrente', icon: 'bank', tint: color.blue },
  { kind: 'card', name: 'Carta di credito', icon: 'balance', tint: color.orange },
  { kind: 'savings', name: 'Risparmi', icon: 'savings', tint: color.purple },
];

/** Colour of each account type in "Dove sono i soldi" (the same as the type's starter icon). */
const kindTints: Record<AccountKind, string> = {
  bank: color.blue, card: color.orange, cash: color.positive, savings: color.purple, investment: color.accent,
};

function orderedAccounts(accounts: LedgerAccount[], order: string[]) {
  const remaining = new Map(accounts.map(account => [account.id, account]));
  const ordered: LedgerAccount[] = [];
  for (const id of order) {
    const account = remaining.get(id);
    if (!account) continue;
    ordered.push(account);
    remaining.delete(id);
  }
  return [...ordered, ...remaining.values()];
}

/** Highest and lowest value of a series as short labels for a chart axis. */
export function axisLabels(values: readonly number[], currency: CurrencyCode, language: 'it' | 'en') {
  if (values.length < 2) return {};
  const scale = 10 ** currencyDecimals[currency];
  return { high: formatCompact(Math.max(...values) / scale, language, 0), low: formatCompact(Math.min(...values) / scale, language, 0) };
}

/**
 * Conti (direction A): the total balance with the liquidity / investments split, the trend, two gradient KPIs, the accounts
 * grouped by type. On desktop `panelId` opens that account's detail in a panel over the veiled list (Monty).
 */
export function AccountsScreen({ panelId, closePanel, openBalance }: { panelId?: string; closePanel?: () => void; openBalance?: boolean }) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const { desktop, ready } = useLayout();
  const { create, edit, kind: presetKind } = useLocalSearchParams<{ create?: string; edit?: string; kind?: string }>();
  const { state, setState, retry } = useLocalSnapshot();
  const [preferredCurrency] = useValuationCurrency();
  const investmentsOn = useInvestmentsEnabled();
  const [draftOrder, setDraftOrder] = useState<string[]>();
  const [savingOrder, setSavingOrder] = useState(false);
  const [orderFailed, setOrderFailed] = useState(false);
  const formOpen = ready && (create === '1' || !!edit);
  const editingOrder = draftOrder !== undefined;
  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const end = today();

  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const { movement } of snapshot?.entries ?? []) {
      const ids = movement.type === 'transfer' ? [movement.fromAccountId, movement.toAccountId] : [movement.accountId];
      for (const id of ids) result.set(id, (result.get(id) ?? 0) + 1);
    }
    return result;
  }, [snapshot]);
  const history = useMemo(() => snapshot && accountBalanceHistory(
    snapshot, snapshot.entries, snapshot.accounts.map(account => account.id), end, 30,
  ), [snapshot, end]);
  const accounts = orderedAccounts(snapshot?.accounts ?? [], draftOrder ?? []);
  const active = accounts.filter(account => !account.archived);
  const archived = accounts.filter(account => account.archived);

  // Keyboard on the desktop panel: Esc closes it, ↑ ↓ open the previous or next account (DESIGN.md → DetailPanel).
  const order = active.map(account => account.id).join(',');
  useEffect(() => {
    if (Platform.OS !== 'web' || !panelId || typeof document === 'undefined') return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      if (event.key === 'Escape') closePanel?.();
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      const ids = order.split(',');
      const next = ids[ids.indexOf(panelId) + (event.key === 'ArrowUp' ? -1 : 1)];
      if (next) {
        event.preventDefault();
        router.setParams({ id: next });
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panelId, closePanel, order, router]);

  const totals = useMemo(() => snapshot && netWorth(snapshot, preferredCurrency, end), [snapshot, preferredCurrency, end]);

  const newAccount = () => router.setParams({ create: '1' });
  const reorderActions = editingOrder && (
    <>
      <Button label={t('Annulla')} variant="ghost" compact disabled={savingOrder} onPress={() => {
        setDraftOrder(undefined);
        setOrderFailed(false);
      }} />
      <Button label={t('Salva ordine')} variant="light" compact disabled={savingOrder || !snapshot} onPress={async () => {
        const next = accounts.map(account => account.id);
        setSavingOrder(true);
        setOrderFailed(false);
        try {
          if (state.status !== 'ready') return;
          await state.archive.saveAccountOrder(next);
          setState({ ...state, snapshot: await state.archive.snapshot() });
          setDraftOrder(undefined);
        } catch {
          setOrderFailed(true);
        } finally {
          setSavingOrder(false);
        }
      }} />
    </>
  );
  const subtitle = desktop && totals && active.length > 0 ? [
    active.length === 1 ? t('1 conto') : t('{0} conti', String(active.length)),
    totals.excluded > 0 ? t('{0} fuori dal totale', String(totals.excluded)) : '',
    quoteNote(snapshot!, totals.included, preferredCurrency, t, language),
  ].filter(Boolean).join(' · ') : undefined;
  const header = (
    <PageHeader title={t('Conti')} subtitle={subtitle} actions={!formOpen && !editingOrder && (desktop
      ? <Button label={t('Nuovo conto')} icon="plus" variant="secondary" compact onPress={newAccount} />
      : <IconButton icon="plus" label={t('Nuovo conto')} onPress={newAccount} />)} />
  );

  if (state.status !== 'ready' || !snapshot || !totals) {
    return (
      <Screen>
        {header}
        {state.status === 'loading' ? (
          <View style={{ gap: space.lg }}>
            <Skeleton height={120} round={radius.card} />
            <Skeleton height={260} round={radius.card} />
          </View>
        ) : (
          <ArchiveStatus status="error" onRetry={retry} />
        )}
      </Screen>
    );
  }

  const { archive } = state;
  const refresh = async () => setState({ status: 'ready', archive, snapshot: await archive.snapshot() });
  const closeEditor = () => router.setParams({ create: undefined, edit: undefined, kind: undefined });
  const form = formOpen && <AccountEditor key={edit ?? 'new'} account={snapshot.accounts.find(a => a.id === edit)}
    archive={archive} snapshot={snapshot} desktop={desktop} close={closeEditor} preset={[...starters, { kind: 'investment' as Kind, name: 'Investimenti', icon: 'chartUp' as IconName, tint: color.accent }].find(item => item.kind === presetKind)} saved={async () => {
      await refresh();
      closeEditor();
    }} />;
  if (formOpen && !desktop) return form;

  function moveAccount(id: string, neighborId: string) {
    setDraftOrder(current => {
      if (!current || !snapshot) return current;
      const next = orderedAccounts(snapshot.accounts, current).map(account => account.id);
      const from = next.indexOf(id);
      const to = next.indexOf(neighborId);
      if (from < 0 || to < 0) return current;
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  }

  const open = (account: LedgerAccount) => desktop
    ? (panelId ? router.setParams({ id: account.id }) : router.push({ pathname: '/account', params: { id: account.id } }))
    : undefined;
  const row = (account: LedgerAccount, subtitleKind: boolean) => (
    <AccountRow key={account.id} account={account} snapshot={snapshot} count={counts.get(account.id) ?? 0} currency={preferredCurrency}
      showKind={subtitleKind} selected={account.id === panelId} onSelect={desktop ? () => open(account) : undefined}
      values={history?.get(account.id)?.map(point => point.value)} />
  );

  // With the Investimenti section on, investment accounts live there; with it off they stay in Conti so nothing is hidden.
  const listed = investmentsOn ? active.filter(account => !isInvestmentAccount(account)) : active;
  const favorites = listed.filter(account => account.favorite);
  const others = listed.filter(account => !account.favorite);
  // Groups by type, in the order of their first account in the user's order.
  const groups = kindGroups
    .map(group => ({ ...group, accounts: others.filter(account => accountKind(account) === group.kind) }))
    .filter(group => group.accounts.length > 0)
    .sort((a, b) => active.indexOf(a.accounts[0]) - active.indexOf(b.accounts[0]));
  const reorder = active.length > 1 && !editingOrder ? { action: t('Riordina'), onAction: () => setDraftOrder(accounts.map(account => account.id)) } : {};

  const lists = editingOrder ? (
    <View style={{ gap: space.lg }}>
      <View style={styles.reorderBar}>
        <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
          <Text style={type.caption}>{t('Usa le frecce per spostare i conti.')}</Text>
          {orderFailed && <Text accessibilityRole="alert" style={styles.orderError}>{t('Impossibile salvare l’ordine dei conti. Riprova.')}</Text>}
        </View>
        <View style={styles.reorderControls}>{reorderActions}</View>
      </View>
      <Card style={styles.listCard}>
        <CardHeader title={t('Tutti i conti')} />
        <View>
          {active.map((account, index) => {
            const above = active[index - 1];
            const below = active[index + 1];
            return (
              <View key={account.id} style={styles.accountRow}>
                <View style={styles.accountLink}>
                  <AccountRow account={account} snapshot={snapshot} count={counts.get(account.id) ?? 0} currency={preferredCurrency} showKind bare={!desktop} />
                </View>
                <View style={styles.reorderControls}>
                  <IconButton icon="star" filled={!!account.favorite} label={t(account.favorite ? 'Rimuovi dai preferiti' : 'Preferito')} onPress={async () => {
                    try {
                      await archive.setAccountFavorite(account.id, !account.favorite);
                      await refresh();
                    } catch { setOrderFailed(true); }
                  }} />
                  <IconButton icon="moveUp" label={t('Sposta {0} in alto', account.name)} disabled={savingOrder || !above}
                    onPress={() => above && moveAccount(account.id, above.id)} />
                  <IconButton icon="moveDown" label={t('Sposta {0} in basso', account.name)} disabled={savingOrder || !below}
                    onPress={() => below && moveAccount(account.id, below.id)} />
                </View>
              </View>
            );
          })}
        </View>
      </Card>
    </View>
  ) : (
    <View style={{ gap: space.lg }}>
      {active.length === 0 && !formOpen && (
        <>
          <Card>
            <EmptyState icon="wallet" title={t('Dove tieni i tuoi soldi?')}
              body={t('Aggiungi i conti che usi. Il saldo totale e i grafici si riempiono da soli.')} />
          </Card>
          <View style={{ gap: space.sm }}>
            <Text style={styles.startTitle}>{t('Inizia da uno di questi')}</Text>
            <Card>
              {starters.map(item => <ListRow key={item.kind} icon={item.icon} tint={item.tint} title={t(item.name)}
                right={<Icon name="plus" size={18} tint={color.textSecondary} />}
                href={{ pathname: '/accounts', params: { create: '1', kind: item.kind } }} flat />)}
            </Card>
          </View>
          <Button label={t('Importa da 1Money')} icon="download" variant="secondary" fit href="/import" />
        </>
      )}
      {favorites.length > 0 && (
        <Card style={styles.listCard}>
          <CardHeader icon="star" title={t('In evidenza')} {...reorder} />
          <View>{favorites.map(account => row(account, true))}</View>
        </Card>
      )}
      {groups.map((group, index) => (
        <Card key={group.kind} style={styles.listCard}>
          <CardHeader title={t(group.title)} {...(index === 0 && favorites.length === 0 ? reorder : {})} />
          <View>{group.accounts.map(account => row(account, false))}</View>
        </Card>
      ))}
      {archived.length > 0 && (
        <Card style={styles.listCard}>
          <CardHeader icon="inbox" title={t('Conti archiviati')} />
          <View>{archived.map(account => row(account, true))}</View>
        </Card>
      )}
    </View>
  );

  const hasAccounts = active.length > 0;
  const hero = hasAccounts && <NetWorthHero totals={totals} snapshot={snapshot} currency={preferredCurrency} desktop={desktop} />;
  const kpis = hasAccounts && <AccountKpis totals={totals} snapshot={snapshot} currency={preferredCurrency} end={end} narrow={!desktop} scroll={!desktop} />;
  const panelAccount = panelId ? snapshot.accounts.find(account => account.id === panelId) : undefined;

  if (!desktop) {
    return (
      <Screen>
        {header}
        {!editingOrder && !formOpen && <AssetsSwitch value="liquidity" />}
        {form}
        {!editingOrder && hero}
        {!editingOrder && kpis}
        {lists}
      </Screen>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        {header}
        {!editingOrder && !formOpen && <AssetsSwitch value="liquidity" />}
        {form}
        <View style={styles.desktopColumns}>
          <View style={{ flex: 1, minWidth: 0, gap: space.lg }}>
            {hero && !editingOrder && <Card style={{ padding: 22 }}>{hero}</Card>}
            {lists}
          </View>
          {hasAccounts && (
            <View style={styles.side}>
              {kpis}
              <WhereMoneyIs totals={totals} currency={preferredCurrency} />
            </View>
          )}
        </View>
      </Screen>
      {panelId && (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          <Pressable accessibilityRole="button" accessibilityLabel={t('Chiudi il dettaglio')} onPress={closePanel} style={[StyleSheet.absoluteFill, { backgroundColor: color.veil }]} />
          <View accessibilityViewIsModal style={styles.panel}>
            {panelAccount ? (
              <AccountPanel key={panelAccount.id} account={panelAccount} snapshot={snapshot} archive={archive} refresh={refresh}
                openBalance={openBalance} close={closePanel ?? (() => undefined)} />
            ) : (
              <View style={{ padding: space.xl }}>
                <EmptyState icon="wallet" title={t('Conto non trovato')} action={<Button label={t('Chiudi')} variant="secondary" onPress={closePanel} />} />
              </View>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

/** "cambio BCE del 3 dic": the newest reference rate used to total the foreign accounts, if any. */
function quoteNote(snapshot: LedgerSnapshot, included: LedgerAccount[], currency: CurrencyCode, t: (text: string, ...args: string[]) => string, language: 'it' | 'en') {
  const foreign = new Set(included.filter(account => account.currency !== currency).map(account => account.currency));
  const quotes = snapshot.quotes.filter(quote => foreign.has(quote.currency) || (quote.currency === currency && foreign.size > 0));
  if (!quotes.length) return '';
  const newest = quotes.reduce((a, b) => a.date >= b.date ? a : b);
  return t('cambio {0} del {1}', newest.source === 'ecb' ? 'BCE' : 'Frankfurter', shortDate(newest.date, language));
}

type Totals = ReturnType<typeof netWorth>;

function NetWorthHero({ totals, snapshot, currency, desktop }: { totals: Totals; snapshot: LedgerSnapshot; currency: CurrencyCode; desktop: boolean }) {
  const { t, language } = useLanguage();
  const change = totals.total.minorUnits - totals.monthStart;
  const percent = totals.monthStart !== 0 ? (change / Math.abs(totals.monthStart)) * 100 : 0;
  const tone = change > 0 ? color.positive : change < 0 ? color.negative : color.textSecondary;
  const axis = axisLabels(totals.trend, currency, language);
  const manual = totals.included.filter(account => account.currency !== currency && totals.manualQuotes.has(account.id));
  const figure = (
    <View style={{ gap: 6, flexShrink: 0 }}>
      <Text style={type.label}>{totals.investments.count > 0 ? t('Patrimonio totale') : t('Saldo totale')}</Text>
      <Amount value={totals.total} size={46} tone={totals.total.minorUnits < 0 ? 'negative' : undefined} />
      <View style={styles.split}>
        <Text style={type.caption}>{t('Liquidità')} <Text style={styles.splitValue}>{formatAmount(totals.liquidity, language)}</Text></Text>
        <Text style={[type.caption, totals.investments.count === 0 && { color: color.textMuted }]}>{t('Investimenti')} <Text style={styles.splitValue}>{formatAmount(totals.investments.value, language)}</Text></Text>
      </View>
      <View style={styles.heroNotes}>
        {change !== 0 && (
          <View style={[styles.pill, { backgroundColor: withAlpha(tone, 0.14) }]}>
            <Icon name={change > 0 ? 'arrowUp' : 'arrowDown'} size={12} tint={tone} />
            <Text style={[styles.pillText, { color: tone }]}>
              {t('{0} da inizio mese', `${change > 0 ? '+' : '−'}${formatCompact(Math.abs(percent), language, 1)} %`)}
            </Text>
          </View>
        )}
        {totals.excluded > 0 && !desktop && (
          <Text style={type.caption}>{totals.excluded === 1 ? t('1 conto fuori dal totale') : t('{0} conti fuori dal totale', String(totals.excluded))}</Text>
        )}
      </View>
      {totals.missing.length > 0 && (
        <Text style={type.caption}>{t('Senza cambio, fuori dal totale: {0}', totals.missing.map(money => formatAmount(money, language)).join(' · '))}</Text>
      )}
      {manual.map(account => (
        <Text key={account.id} style={type.caption}>{account.name} · {t('Cambio manuale')} · {totals.manualQuotes.get(account.id)?.date}</Text>
      ))}
      {!desktop && !!quoteNote(snapshot, totals.included, currency, t, language) && (
        <Text style={[type.caption, { color: color.textMuted }]}>{quoteNote(snapshot, totals.included, currency, t, language)}</Text>
      )}
    </View>
  );
  const chart = (
    <BalanceArea values={totals.trend} height={desktop ? 132 : 84} tint={color.text} label={t('Grafico del saldo totale degli ultimi 30 giorni')}
      high={desktop ? axis.high : undefined} low={desktop ? axis.low : undefined} from={desktop ? shortDate(shiftDay(today(), -29), language) : undefined} to={desktop ? t('Oggi') : undefined} />
  );
  if (desktop) {
    return (
      <View style={{ flexDirection: 'row', gap: space.xxl, alignItems: 'flex-end' }}>
        {figure}
        <View style={{ flex: 1, minWidth: 0 }}>{chart}</View>
      </View>
    );
  }
  return <View style={{ gap: space.lg }}>{figure}{chart}</View>;
}

/** The two gradient KPIs of Conti: change of the total this month (cobalt) and spending this month (magenta). */
function AccountKpis({ totals, snapshot, currency, end, narrow, scroll }: {
  totals: Totals; snapshot: LedgerSnapshot; currency: CurrencyCode; end: string; narrow?: boolean; scroll?: boolean;
}) {
  const { t, language } = useLanguage();
  const month = end.slice(0, 7);
  const previousMonth = shiftMonth(month, -1);
  const movements = snapshot.entries.map(entry => entry.movement);
  const change = totals.total.minorUnits - totals.monthStart;
  const spent = flowTotals(movements, { from: `${month}-01`, to: end }, currency).expense;
  const previousEnd = `${previousMonth}-${String(Math.min(Number(end.slice(8, 10)), Number(monthPeriod(previousMonth).to.slice(8, 10)))).padStart(2, '0')}`;
  const spentBefore = flowTotals(movements, { from: `${previousMonth}-01`, to: previousEnd }, currency).expense;
  const spentChange = spentBefore.minorUnits > 0n ? Number((spent.minorUnits - spentBefore.minorUnits) * 1000n / spentBefore.minorUnits) / 10 : undefined;
  const count = narrow ? 14 : 28;
  const days = Array.from({ length: count }, (_, index) => shiftDay(end, index - count + 1));
  const byDay = new Map<string, number>();
  for (const movement of movements) {
    if (movement.type !== 'expense' || movement.amount.currency !== currency || !inPeriod(movement.date, { from: days[0], to: end })) continue;
    byDay.set(movement.date, (byDay.get(movement.date) ?? 0) + movement.amount.minorUnits);
  }
  const daily = days.map(date => byDay.get(date) ?? 0);
  const peak = Math.max(1, ...daily);
  const trend = totals.trend.slice(-count);
  const low = Math.min(...trend);
  const span = Math.max(1, Math.max(...trend) - low);
  const lastMonthChange = totals.monthStart - totals.previousMonthStart;
  const value = (money: Money, signed = false) => <Amount value={money} size={narrow ? 26 : 30} signed={signed} dim={false} style={kpiText.value} />;
  const cards = [
    <GradientKpi key="balance" compact={!narrow} kind="balance" icon="wallet" label={t('Questo mese')} value={value({ currency, minorUnits: change }, true)}
      delta={t('{0} a {1}', formatAmount({ currency, minorUnits: lastMonthChange }, language, true), monthLabel(previousMonth, language, false).toLowerCase())}
      tiles={trend.map(point => (point - low) / span)} style="rise"
      accessibilityLabel={`${t('Questo mese')}: ${formatAmount({ currency, minorUnits: change }, language, true)}`} />,
    <GradientKpi key="spent" compact={!narrow} kind="spent" icon="cart" label={t('Uscite')}
      value={value({ currency, minorUnits: Number(spent.minorUnits) })} href="/analysis" style="wave" tiles={daily.map(amount => amount / peak)}
      delta={spentChange === undefined ? monthLabel(month, language, false) : t('{0} vs {1}', `${spentChange > 0 ? '+' : spentChange < 0 ? '−' : ''}${formatCompact(Math.abs(spentChange), language, 0)} %`,
        monthLabel(previousMonth, language, false).toLowerCase())} />,
  ];
  if (scroll) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.kpiScroller} contentContainerStyle={styles.kpiScroll}>
        {cards.map(card => <View key={card.key} style={{ width: 232, flexDirection: 'row' }}>{card}</View>)}
      </ScrollView>
    );
  }
  if (narrow) return <View style={styles.kpis}>{cards}</View>;
  return <View style={styles.kpiStack}>{cards.map(card => <View key={card.key} style={{ flexDirection: 'row' }}>{card}</View>)}</View>;
}

/** Desktop side card: how the total splits across the account types. */
function WhereMoneyIs({ totals, currency }: { totals: Totals; currency: CurrencyCode }) {
  const { t } = useLanguage();
  const parts = kindGroups.map(group => ({ ...group, value: totals.byKind.get(group.kind) ?? 0 })).filter(part => part.value !== 0);
  const positive = parts.reduce((sum, part) => sum + Math.max(0, part.value), 0);
  if (!parts.length) return null;
  return (
    <Card>
      <CardHeader title={t('Dove sono i soldi')} />
      <View style={styles.stack}>
        {parts.filter(part => part.value > 0).map(part => (
          <View key={part.kind} style={{ flex: part.value, backgroundColor: kindTints[part.kind], borderRadius: 3 }} />
        ))}
      </View>
      <View>
        {parts.map(part => (
          <View key={part.kind} style={styles.legendRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 }}>
              <View style={[styles.legendDot, { backgroundColor: kindTints[part.kind] }]} />
              <Text numberOfLines={1} style={type.body}>{t(part.title)}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
              <Amount value={{ currency, minorUnits: part.value }} size={14} />
              <Text style={[type.caption, { minWidth: 34, textAlign: 'right' }]}>
                {part.value > 0 && positive > 0 ? `${Math.round((part.value / positive) * 100)} %` : '—'}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}

function AccountRow({ account, snapshot, count, values, onSelect, selected, showKind, currency, bare }: {
  account: LedgerAccount;
  snapshot: LedgerSnapshot;
  count: number;
  onSelect?: () => void;
  selected?: boolean;
  values?: number[];
  showKind: boolean;
  currency: CurrencyCode;
  /** Name and subtitle only (reorder mode on the phone, where the arrows need the room). */
  bare?: boolean;
}) {
  const { t, language } = useLanguage();
  const look = accountAppearance(account);
  const balance = snapshot.balances.get(account.id) ?? { currency: account.currency, minorUnits: 0 };
  const converted = convertedBalance(snapshot, account, currency);
  const subtitle = [
    showKind && t(kindLabels[accountKind(account)]).toLowerCase() !== account.name.trim().toLowerCase()
      ? t(kindLabels[accountKind(account)]) : `${count} ${t(count === 1 ? 'movimento' : 'movimenti')}`,
    account.currency !== currency ? account.currency : '',
    account.includeInTotal === 0 && !account.archived ? t('fuori dal totale') : '',
  ].filter(Boolean).join(' · ');
  const right: ReactNode = (
    <View style={styles.rowRight}>
      {values && !account.archived && onSelect && <Sparkline values={values} tint={look.color} />}
      <View style={{ alignItems: 'flex-end' }}>
        <Amount value={balance} tone={balance.minorUnits < 0 ? 'negative' : undefined} />
        {converted && <Text style={type.caption}>≈ {formatAmount(converted, language)}</Text>}
      </View>
    </View>
  );
  return (
    <ListRow flat icon={look.icon} tint={look.color} title={account.name} subtitle={subtitle} selected={selected}
      onPress={bare ? undefined : onSelect} href={bare || onSelect ? undefined : { pathname: '/account', params: { id: account.id } }} right={bare ? undefined : right} />
  );
}

const styles = StyleSheet.create({
  startTitle: { ...type.caption, textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: space.xs },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  accountLink: { flex: 1, minWidth: 0 },
  reorderControls: { flexDirection: 'row', gap: space.sm },
  reorderBar: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  orderError: { ...type.caption, color: color.negative },
  listCard: { paddingHorizontal: 8, paddingTop: 10, paddingBottom: 6, gap: space.xs },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  split: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md, rowGap: 2 },
  splitValue: { fontFamily: font.medium, color: color.text },
  heroNotes: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, marginTop: 2 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, paddingHorizontal: 9, borderRadius: radius.pill },
  pillText: { fontFamily: font.semibold, fontSize: 12 },
  kpis: { flexDirection: 'row', gap: space.md },
  kpiStack: { gap: space.md },
  kpiScroller: { marginHorizontal: -16, flexGrow: 0 },
  kpiScroll: { paddingHorizontal: 16, gap: space.md },
  desktopColumns: { flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' },
  side: { width: 372, gap: space.lg },
  stack: { flexDirection: 'row', height: 12, gap: 3 },
  legendRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, paddingVertical: 7 },
  legendDot: { width: 8, height: 8, borderRadius: 2 },
  panel: { position: 'absolute', top: 0, right: 0, bottom: 0, width: 460, maxWidth: '100%', backgroundColor: color.sheet, borderLeftWidth: 1,
    borderColor: color.borderStrong, boxShadow: elevation.float },
});
