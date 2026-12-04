import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { isInvestmentAccount } from '@/domain/ledger/investments';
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
import { useInvestmentsEnabled } from '@/features/preferences/use-investments';
import { useLanguage } from '@/i18n/use-language';
import {
  ArchiveStatus, Amount, Button, Card, CardHeader, EmptyState, IconBadge, IconButton, ListRow, PageHeader, Screen, Skeleton, useLayout,
} from '@/ui/components';
import { axisAmount, currencySymbol, dayLabel, formatAmount, formatCompact, monthLabel, shiftDay, shiftMonth, shortDate } from '@/ui/format';
import { LineChart } from '@/ui/line-chart';
import { Icon, type IconName } from '@/ui/icon';
import { Donut } from '@/ui/charts';
import { SortableGrid } from '@/ui/sortable';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';

import { AssetsSwitch } from './assets-switch';
import { Sparkline } from './balance-chart';
import { GradientKpi, KpiBars, KpiTrend, kpiText } from './gradient-kpi';
import { accountKind, convertedBalance, kindGroups, kindLabels, netWorth, type AccountKind } from './totals';

const starters: { kind: Kind; name: string; icon: IconName; tint: string }[] = [
  { kind: 'cash', name: 'Contanti', icon: 'money', tint: color.positive },
  { kind: 'bank', name: 'Conto corrente', icon: 'bank', tint: color.blue },
  { kind: 'card', name: 'Carta di credito', icon: 'balance', tint: color.orange },
  { kind: 'savings', name: 'Risparmi', icon: 'savings', tint: color.purple },
];
const presets = [...starters, { kind: 'investment' as Kind, name: 'Investimenti', icon: 'chartUp' as IconName, tint: color.accent }];

const kindIcons: Record<AccountKind, IconName> = { bank: 'bank', card: 'balance', cash: 'money', savings: 'savings', investment: 'chartUp' };

/** Height of a row in edit mode: fixed, because the drag-and-drop grid needs same-size cells. */
const editRowHeight = 64;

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

/**
 * Account editor sessions driven by the route (`?create=1`, `?edit=<id>`, `&kind=`): each opening gets a new key, so
 * the form starts from fresh data, while closing keeps the last target mounted and the sheet can animate out.
 */
function useEditorSession(open: boolean, edit: string | undefined, kind: string | undefined) {
  const [session, setSession] = useState({ open: false, count: 0, edit: undefined as string | undefined, kind: undefined as string | undefined });
  if (open && (!session.open || session.edit !== edit || session.kind !== kind)) {
    setSession({ open: true, count: session.count + 1, edit, kind });
  } else if (!open && session.open) {
    setSession({ ...session, open: false });
  }
  return session;
}

/**
 * Conti (direction A). Hierarchy: the total (with the liquidity / investments split and the trend) on top, then the
 * accounts grouped by type, then the context (this month, where the money is). "Modifica" turns the list into one
 * sortable list (drag the handle, star, pencil for the editor). An account opens its own page (/account).
 */
export function AccountsScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { desktop, ready } = useLayout();
  const { create, edit, kind: presetKind } = useLocalSearchParams<{ create?: string; edit?: string; kind?: string }>();
  const { state, setState, retry } = useLocalSnapshot();
  const [preferredCurrency] = useValuationCurrency();
  const investmentsOn = useInvestmentsEnabled();
  const [editing, setEditing] = useState(false);
  const [pendingOrder, setPendingOrder] = useState<string[]>();
  const [problem, setProblem] = useState<string>();
  const formOpen = ready && (create === '1' || !!edit);
  const session = useEditorSession(formOpen, edit, presetKind);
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
  const history = useMemo(() => snapshot && desktop ? accountBalanceHistory(
    snapshot, snapshot.entries, snapshot.accounts.map(account => account.id), end, 30,
  ) : undefined, [snapshot, end, desktop]);
  const totals = useMemo(() => snapshot && netWorth(snapshot, preferredCurrency, end), [snapshot, preferredCurrency, end]);

  const accounts = orderedAccounts(snapshot?.accounts ?? [], pendingOrder ?? []);
  const active = accounts.filter(account => !account.archived);
  const archived = accounts.filter(account => account.archived);
  // With the Investimenti section on, investment accounts live there; with it off they stay in Conti so nothing is hidden.
  const listed = investmentsOn ? active.filter(account => !isInvestmentAccount(account)) : active;
  const canEdit = listed.length > 0;
  const isEditing = editing && canEdit;

  const newAccount = () => router.setParams({ create: '1' });
  // One action in the header, on every size: the pencil. Adding, ordering and highlighting accounts live in the edit mode.
  const actions = isEditing
    ? <Button label={t('Fine')} icon="check" variant="light" compact onPress={() => { setEditing(false); setProblem(undefined); }} />
    : <IconButton icon="edit" label={t('Modifica')} onPress={() => setEditing(true)} />;
  const header = <PageHeader title={t('Conti')} actions={canEdit || isEditing ? actions : <IconButton icon="plus" label={t('Nuovo conto')} onPress={newAccount} />} />;

  if (state.status !== 'ready' || !snapshot || !totals) {
    return (
      <Screen>
        {header}
        {state.status === 'loading' ? (
          <View style={{ gap: space.lg }}>
            <Skeleton height={desktop ? 200 : 140} round={radius.card} />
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
  const openEditor = (account: LedgerAccount) => router.setParams({ edit: account.id });
  const openAccount = (account: LedgerAccount) => router.push({ pathname: '/account', params: { id: account.id } });

  /** Saves a new order of the listed accounts; hidden and archived accounts keep their slots. */
  async function saveOrder(listedIds: string[]) {
    const wanted = new Set(listedIds);
    let next = 0;
    const order = accounts.map(account => wanted.has(account.id) ? listedIds[next++] : account.id);
    setPendingOrder(order);
    setProblem(undefined);
    try {
      await archive.saveAccountOrder(order);
      await refresh();
    } catch {
      setProblem(t('Impossibile salvare l’ordine dei conti. Riprova.'));
    } finally {
      setPendingOrder(undefined);
    }
  }
  function move(account: LedgerAccount, delta: -1 | 1) {
    const ids = listed.map(item => item.id);
    const from = ids.indexOf(account.id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    void saveOrder(ids);
  }
  async function toggleFavorite(account: LedgerAccount) {
    setProblem(undefined);
    try {
      await archive.setAccountFavorite(account.id, !account.favorite);
      await refresh();
    } catch {
      setProblem(t('Impossibile aggiornare il conto.'));
    }
  }

  const editorAccount = session.edit ? snapshot.accounts.find(account => account.id === session.edit) : undefined;
  const editor = session.count > 0 && (
    <AccountEditor key={`${session.count}:${session.edit ?? 'new'}`} visible={formOpen} account={editorAccount}
      archive={archive} snapshot={snapshot} close={closeEditor} preset={presets.find(item => item.kind === session.kind)}
      saved={async () => { await refresh(); closeEditor(); }} />
  );

  const row = (account: LedgerAccount, showKind: boolean) => (
    <AccountRow key={account.id} account={account} snapshot={snapshot} count={counts.get(account.id) ?? 0} currency={preferredCurrency}
      showKind={showKind} onSelect={() => openAccount(account)} values={history?.get(account.id)?.map(point => point.value)} />
  );
  const favorites = listed.filter(account => account.favorite);
  const others = listed.filter(account => !account.favorite);
  // Groups by type, in the order of their first account in the user's order.
  const groups = kindGroups
    .map(group => ({ ...group, accounts: others.filter(account => accountKind(account) === group.kind) }))
    .filter(group => group.accounts.length > 0)
    .sort((a, b) => active.indexOf(a.accounts[0]) - active.indexOf(b.accounts[0]));

  const empty = active.length === 0 && (
    <View style={{ gap: space.lg }}>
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
    </View>
  );

  const editList = (
    <Card>
      <View style={styles.editHead}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text accessibilityRole="header" style={type.cardTitle}>{t('Ordine e preferiti')}</Text>
          <Text style={type.caption}>{t('Trascina la maniglia per spostare un conto. La stella lo mette in evidenza, la matita apre le sue impostazioni.')}</Text>
        </View>
        <Button label={t('Nuovo conto')} icon="plus" variant="secondary" compact onPress={newAccount} />
      </View>
      {!!problem && <Text accessibilityRole="alert" style={styles.problem}>{problem}</Text>}
      <SortableGrid items={listed} keyOf={account => account.id} columns={1} itemHeight={editRowHeight} onReorder={ids => void saveOrder(ids)}
        renderItem={(account, { dragging }) => (
          <EditRow account={account} dragging={dragging} subtitle={accountSubtitle(account, counts.get(account.id) ?? 0, preferredCurrency, true, t)}
            onFavorite={() => void toggleFavorite(account)} onEdit={() => openEditor(account)}
            onMove={delta => move(account, delta)} />
        )} />
    </Card>
  );

  const lists = isEditing ? editList : (
    <View style={{ gap: space.lg }}>
      {empty}
      {!!problem && <Text accessibilityRole="alert" style={styles.problem}>{problem}</Text>}
      {favorites.length > 0 && (
        <Card>
          <CardHeader icon="star" title={t('In evidenza')} />
          <View style={styles.rows}>{favorites.map(account => row(account, true))}</View>
        </Card>
      )}
      {groups.map(group => (
        <Card key={group.kind}>
          <CardHeader icon={kindIcons[group.kind]} title={t(group.title)} />
          <View style={styles.rows}>{group.accounts.map(account => row(account, false))}</View>
        </Card>
      ))}
      {archived.length > 0 && (
        <Card>
          <CardHeader icon="inbox" title={t('Conti archiviati')} />
          <View style={styles.rows}>{archived.map(account => row(account, true))}</View>
        </Card>
      )}
    </View>
  );

  const hasAccounts = active.length > 0;
  const hero = hasAccounts && <NetWorthHero totals={totals} snapshot={snapshot} currency={preferredCurrency} desktop={desktop} />;

  if (!desktop) {
    return (
      <Screen>
        {header}
        {!isEditing && <AssetsSwitch value="liquidity" />}
        {!isEditing && hero}
        {lists}
        {!isEditing && hasAccounts && <AccountKpis totals={totals} snapshot={snapshot} currency={preferredCurrency} end={end} layout="scroll" />}
        {editor}
      </Screen>
    );
  }
  return (
    <Screen>
      {header}
      <AssetsSwitch value="liquidity" />
      {hero && <Card style={styles.heroCard}>{hero}</Card>}
      <View style={styles.desktopColumns}>
        <View style={{ flex: 1, minWidth: 0, gap: space.lg }}>{lists}</View>
        {hasAccounts && (
          <View style={styles.side}>
            <AccountKpis totals={totals} snapshot={snapshot} currency={preferredCurrency} end={end} layout="stack" />
            <WhereMoneyIs totals={totals} snapshot={snapshot} currency={preferredCurrency} />
          </View>
        )}
      </View>
      {editor}
    </Screen>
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

/** Second line of an account row: its type (or number of movements), a foreign currency, "fuori dal totale". */
function accountSubtitle(account: LedgerAccount, count: number, currency: CurrencyCode, showKind: boolean, t: (text: string, ...args: string[]) => string) {
  const kind = t(kindLabels[accountKind(account)]);
  return [
    showKind && kind.toLowerCase() !== account.name.trim().toLowerCase() ? kind : `${count} ${t(count === 1 ? 'movimento' : 'movimenti')}`,
    account.currency !== currency ? account.currency : '',
    account.includeInTotal === 0 && !account.archived ? t('fuori dal totale') : '',
  ].filter(Boolean).join(', ');
}

type Totals = ReturnType<typeof netWorth>;

function NetWorthHero({ totals, snapshot, currency, desktop }: { totals: Totals; snapshot: LedgerSnapshot; currency: CurrencyCode; desktop: boolean }) {
  const { t, language } = useLanguage();
  const change = totals.total.minorUnits - totals.monthStart;
  const percent = totals.monthStart !== 0 ? (change / Math.abs(totals.monthStart)) * 100 : 0;
  const tone = change > 0 ? color.positive : change < 0 ? color.negative : color.textSecondary;
  const end = today();
  const manual = totals.included.filter(account => account.currency !== currency && totals.manualQuotes.has(account.id));
  const note = quoteNote(snapshot, totals.included, currency, t, language);
  const figure = (
    <View style={{ gap: 6, flexShrink: 0, maxWidth: desktop ? 420 : undefined }}>
      <Text style={type.label}>{totals.investments.count > 0 ? t('Patrimonio totale') : t('Saldo totale')}</Text>
      <Amount value={totals.total} size={desktop ? 52 : 44} tone={totals.total.minorUnits < 0 ? 'negative' : undefined} />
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
      <View style={[styles.split, desktop && { marginTop: space.md }]}>
        <View style={styles.splitItem}>
          <Text style={type.caption}>{t('Liquidità')}</Text>
          <Text style={styles.splitValue}>{formatAmount(totals.liquidity, language)}</Text>
        </View>
        <View style={styles.splitDivider} />
        <View style={styles.splitItem}>
          <Text style={type.caption}>{t('Investimenti')}</Text>
          <Text style={[styles.splitValue, totals.investments.count === 0 && { color: color.textMuted }]}>{formatAmount(totals.investments.value, language)}</Text>
        </View>
      </View>
      {totals.missing.length > 0 && (
        <Text style={type.caption}>{t('Senza cambio, fuori dal totale: {0}', totals.missing.map(money => formatAmount(money, language)).join(', '))}</Text>
      )}
      {manual.map(account => (
        <Text key={account.id} style={type.caption}>{t('{0}: cambio manuale del {1}', account.name, shortDate(totals.manualQuotes.get(account.id)?.date ?? end, language))}</Text>
      ))}
      {!desktop && !!note && <Text style={[type.caption, { color: color.textMuted }]}>{note}</Text>}
    </View>
  );
  const chart = (
    <LineChart values={totals.trend} dates={totals.trend.map((_, index) => shiftDay(end, index - totals.trend.length + 1))} tint={color.accent}
      height={desktop ? 170 : 110} compact={!desktop}
      formatValue={value => formatAmount({ currency, minorUnits: Math.round(value) }, language)}
      formatAxis={value => axisAmount(value, currency, language)}
      formatDate={(date, long) => long ? dayLabel(date, language) : shortDate(date, language)}
      accessibilityLabel={t('Grafico del saldo totale degli ultimi 30 giorni')} />
  );
  if (desktop) {
    return (
      <View style={{ flexDirection: 'row', gap: space.xxxl, alignItems: 'center' }}>
        {figure}
        <View style={{ flex: 1, minWidth: 0, gap: space.sm }}>
          <Text style={[type.label, { alignSelf: 'flex-end' }]}>{t('Ultimi 30 giorni')}</Text>
          {chart}
        </View>
      </View>
    );
  }
  return <View style={{ gap: space.lg }}>{figure}{chart}</View>;
}

/**
 * The two gradient KPIs of Conti. "Questo mese": change of the total since the end of last month, with the line of
 * the total day by day. "Uscite": spending this month, with one bar per day of the month, the average per day and
 * the days left.
 */
function AccountKpis({ totals, snapshot, currency, end, layout }: {
  totals: Totals; snapshot: LedgerSnapshot; currency: CurrencyCode; end: string; layout: 'scroll' | 'stack';
}) {
  const { t, language } = useLanguage();
  const month = end.slice(0, 7);
  const previousMonth = shiftMonth(month, -1);
  const monthEnd = monthPeriod(month).to;
  const movements = snapshot.entries.map(entry => entry.movement);
  const change = totals.total.minorUnits - totals.monthStart;
  const spent = flowTotals(movements, { from: `${month}-01`, to: end }, currency).expense;
  const previousEnd = `${previousMonth}-${String(Math.min(Number(end.slice(8, 10)), Number(monthPeriod(previousMonth).to.slice(8, 10)))).padStart(2, '0')}`;
  const spentBefore = flowTotals(movements, { from: `${previousMonth}-01`, to: previousEnd }, currency).expense;
  const spentChange = spentBefore.minorUnits > 0n ? Number((spent.minorUnits - spentBefore.minorUnits) * 1000n / spentBefore.minorUnits) / 10 : undefined;

  const todayIndex = Number(end.slice(8, 10)) - 1;
  const daily = Array.from({ length: Number(monthEnd.slice(8, 10)) }, () => 0);
  for (const movement of movements) {
    if (movement.type !== 'expense' || movement.amount.currency !== currency || !inPeriod(movement.date, { from: `${month}-01`, to: end })) continue;
    daily[Number(movement.date.slice(8, 10)) - 1] += movement.amount.minorUnits;
  }
  const average = Math.round(Number(spent.minorUnits) / (todayIndex + 1));
  const left = daily.length - todayIndex - 1;
  // The total from the end of last month to today (the trend ends today, one point per day).
  const balanceLine = [totals.monthStart, ...totals.trend.slice(-Math.min(totals.trend.length, todayIndex + 1))];
  const lastMonthChange = totals.monthStart - totals.previousMonthStart;
  const narrow = layout === 'scroll';
  const value = (money: Money, signed = false) => <Amount value={money} size={narrow ? 28 : 32} signed={signed} dim={false} style={kpiText.value} />;
  const first = shortDate(`${month}-01`, language);
  const cards = [
    <GradientKpi key="balance" compact kind="balance" icon="wallet" label={t('Questo mese')} value={value({ currency, minorUnits: change }, true)}
      delta={t('{0} a {1}', formatAmount({ currency, minorUnits: lastMonthChange }, language, true), monthLabel(previousMonth, language, false).toLowerCase())}
      chart={<KpiTrend values={balanceLine} from={first} to={t('Oggi')} />}
      footer={t('Inizio mese {0}', formatAmount({ currency, minorUnits: totals.monthStart }, language))}
      accessibilityLabel={`${t('Questo mese')}: ${formatAmount({ currency, minorUnits: change }, language, true)}`} />,
    <GradientKpi key="spent" compact kind="spent" icon="cart" label={t('Uscite')} href="/analysis"
      value={value({ currency, minorUnits: Number(spent.minorUnits) })}
      delta={spentChange === undefined ? monthLabel(month, language, false) : t('{0} vs {1}', `${spentChange > 0 ? '+' : spentChange < 0 ? '−' : ''}${formatCompact(Math.abs(spentChange), language, 0)} %`,
        monthLabel(previousMonth, language, false).toLowerCase())}
      chart={<KpiBars values={daily} todayIndex={todayIndex} from={first} to={shortDate(monthEnd, language)} />}
      footer={[
        t('{0} al giorno', formatAmount({ currency, minorUnits: average }, language)),
        left === 1 ? t('1 giorno rimasto') : left > 1 ? t('{0} giorni rimasti', String(left)) : '',
      ].filter(Boolean).join(', ')}
      accessibilityLabel={`${t('Uscite')}: ${formatAmount({ currency, minorUnits: Number(spent.minorUnits) }, language)}`} />,
  ];
  if (narrow) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.kpiScroller} contentContainerStyle={styles.kpiScroll}>
        {cards.map(card => <View key={card.key} style={styles.kpiSlide}>{card}</View>)}
      </ScrollView>
    );
  }
  return <View style={styles.kpiStack}>{cards.map(card => <View key={card.key} style={{ flexDirection: 'row' }}>{card}</View>)}</View>;
}

/**
 * Side card: where the money of the total is, account by account. A donut of the accounts with money (each in its own
 * colour) and the list with amount and share; accounts in the red (cards, loans) are listed apart, under "Debiti".
 */
function WhereMoneyIs({ totals, snapshot, currency }: { totals: Totals; snapshot: LedgerSnapshot; currency: CurrencyCode }) {
  const { t, language } = useLanguage();
  const value = (account: LedgerAccount) => account.currency === currency
    ? snapshot.balances.get(account.id)?.minorUnits ?? 0
    : convertedBalance(snapshot, account, currency)?.minorUnits;
  const parts = totals.included.map(account => ({ account, look: accountAppearance(account), value: value(account) }))
    .filter((part): part is { account: LedgerAccount; look: ReturnType<typeof accountAppearance>; value: number } => part.value !== undefined && part.value !== 0)
    .sort((a, b) => b.value - a.value);
  const assets = parts.filter(part => part.value > 0);
  const debts = parts.filter(part => part.value < 0);
  const positive = assets.reduce((sum, part) => sum + part.value, 0);
  if (!parts.length) return null;
  const share = (amount: number) => positive > 0 ? Math.round((amount / positive) * 100) : 0;
  return (
    <Card>
      <CardHeader icon="chart" title={t('Dove sono i soldi')} />
      {assets.length > 0 && (
        <View style={styles.whereTop}>
          <Donut size={132} thickness={16} label={t('Dove sono i soldi')}
            slices={assets.map(part => ({ key: part.account.id, value: part.value, color: part.look.color }))}>
            <Text style={type.caption}>{assets.length === 1 ? t('1 conto') : t('{0} conti', String(assets.length))}</Text>
            <Text style={styles.whereTotal}>{`${formatCompact(positive / 10 ** currencyDecimals[currency], language, 1)} ${currencySymbol(currency)}`}</Text>
          </Donut>
          <View style={styles.whereTopList}>
            {assets.slice(0, 4).map(part => (
              <View key={part.account.id} style={styles.whereChip}>
                <View style={[styles.legendDot, { backgroundColor: part.look.color }]} />
                <Text numberOfLines={1} style={[type.caption, { flex: 1 }]}>{part.account.name}</Text>
                <Text style={styles.whereShare}>{share(part.value)} %</Text>
              </View>
            ))}
            {assets.length > 4 && <Text style={type.caption}>{t('e altri {0}', String(assets.length - 4))}</Text>}
          </View>
        </View>
      )}
      <View style={{ gap: space.md }}>
        {assets.map(part => (
          <View key={part.account.id} style={styles.whereRow}>
            <IconBadge icon={part.look.icon} tint={part.look.color} size={32} />
            <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
              <View style={styles.whereLine}>
                <Text numberOfLines={1} style={[type.bodyStrong, { flex: 1 }]}>{part.account.name}</Text>
                <Amount value={{ currency, minorUnits: part.value }} size={14} />
              </View>
              <View style={styles.whereTrack}>
                <View style={[styles.whereFill, { width: `${Math.max(2, share(part.value))}%`, backgroundColor: part.look.color }]} />
              </View>
            </View>
          </View>
        ))}
        {debts.length > 0 && <Text accessibilityRole="header" style={[type.label, { marginTop: space.xs }]}>{t('Debiti')}</Text>}
        {debts.map(part => (
          <View key={part.account.id} style={styles.whereRow}>
            <IconBadge icon={part.look.icon} tint={part.look.color} size={32} />
            <Text numberOfLines={1} style={[type.bodyStrong, { flex: 1 }]}>{part.account.name}</Text>
            <Amount value={{ currency, minorUnits: part.value }} size={14} tone="negative" />
          </View>
        ))}
      </View>
    </Card>
  );
}

function AccountRow({ account, snapshot, count, values, onSelect, showKind, currency }: {
  account: LedgerAccount;
  snapshot: LedgerSnapshot;
  count: number;
  onSelect: () => void;
  /** Last 30 days of the balance (desktop only). */
  values?: number[];
  showKind: boolean;
  currency: CurrencyCode;
}) {
  const { t, language } = useLanguage();
  const look = accountAppearance(account);
  const balance = snapshot.balances.get(account.id) ?? { currency: account.currency, minorUnits: 0 };
  const converted = convertedBalance(snapshot, account, currency);
  const right: ReactNode = (
    <View style={styles.rowRight}>
      {values && !account.archived && <Sparkline values={values} tint={look.color} />}
      <View style={{ alignItems: 'flex-end' }}>
        <Amount value={balance} tone={balance.minorUnits < 0 ? 'negative' : undefined} />
        {converted && <Text style={type.caption}>≈ {formatAmount(converted, language)}</Text>}
      </View>
      <Icon name="forward" size={14} tint={color.textMuted} />
    </View>
  );
  return (
    <ListRow flat icon={look.icon} tint={look.color} title={account.name} subtitle={accountSubtitle(account, count, currency, showKind, t)}
      onPress={onSelect} right={right} />
  );
}

/** Row of the edit mode: handle, account, star (favourite) and pencil (editor). Screen readers get move up / down. */
function EditRow({ account, subtitle, dragging, onFavorite, onEdit, onMove }: {
  account: LedgerAccount; subtitle: string; dragging: boolean; onFavorite: () => void; onEdit: () => void; onMove: (delta: -1 | 1) => void;
}) {
  const { t } = useLanguage();
  const look = accountAppearance(account);
  return (
    <View style={[styles.editRow, dragging && styles.editRowDragging]}>
      <View aria-hidden style={styles.grip}>
        {Array.from({ length: 6 }, (_, index) => <View key={index} style={styles.gripDot} />)}
      </View>
      <View accessible accessibilityLabel={`${account.name}, ${subtitle}`} accessibilityHint={t('Trascina per spostare il conto')}
        accessibilityActions={[{ name: 'moveUp', label: t('Sposta {0} in alto', account.name) }, { name: 'moveDown', label: t('Sposta {0} in basso', account.name) }]}
        onAccessibilityAction={event => onMove(event.nativeEvent.actionName === 'moveUp' ? -1 : 1)}
        style={styles.editCopy}>
        <IconBadge icon={look.icon} tint={look.color} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={type.bodyStrong}>{account.name}</Text>
          <Text numberOfLines={1} style={type.caption}>{subtitle}</Text>
        </View>
      </View>
      <IconButton icon="star" filled={!!account.favorite} label={t(account.favorite ? 'Rimuovi dai preferiti' : 'Preferito')} onPress={onFavorite} />
      <IconButton icon="edit" label={t('Modifica {0}', account.name)} onPress={onEdit} />
    </View>
  );
}

const styles = StyleSheet.create({
  startTitle: { ...type.caption, textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: space.xs },
  problem: { ...type.caption, color: color.negative },
  heroCard: { padding: space.xxl },
  // Rows have their own 10 pt inset: pulling them out by as much lines their icons up with the card title.
  rows: { marginHorizontal: -10 },
  editHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  split: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginTop: space.sm },
  splitItem: { gap: 2 },
  splitDivider: { width: 1, alignSelf: 'stretch', backgroundColor: color.border },
  splitValue: { fontFamily: font.semibold, fontSize: 15, color: color.text, fontVariant: ['tabular-nums'] },
  heroNotes: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, marginTop: 2 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, paddingHorizontal: 9, borderRadius: radius.pill },
  pillText: { fontFamily: font.semibold, fontSize: 12 },
  kpiStack: { gap: space.lg },
  kpiScroller: { marginHorizontal: -16, flexGrow: 0 },
  kpiScroll: { paddingHorizontal: 16, gap: space.md },
  kpiSlide: { width: 286, flexDirection: 'row' },
  desktopColumns: { flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' },
  side: { width: 360, gap: space.lg },
  whereTop: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  whereTopList: { flex: 1, minWidth: 0, gap: 8 },
  whereChip: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  whereShare: { fontFamily: font.semibold, fontSize: 12.5, color: color.text, fontVariant: ['tabular-nums'] },
  whereTotal: { fontFamily: font.semibold, fontSize: 18, color: color.text, fontVariant: ['tabular-nums'] },
  whereRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  whereLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  whereTrack: { height: 5, borderRadius: 3, backgroundColor: color.surfacePressed, overflow: 'hidden' },
  whereFill: { height: '100%', borderRadius: 3 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  editRow: { height: editRowHeight, userSelect: 'none', flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: space.xs, paddingRight: space.xs,
    borderRadius: radius.row },
  editRowDragging: { backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.borderStrong },
  editCopy: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md },
  grip: { width: 22, height: 28, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 4 },
  gripDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: color.textMuted },
});
