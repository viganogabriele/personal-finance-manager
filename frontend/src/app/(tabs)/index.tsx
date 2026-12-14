import { Link, useRouter } from 'expo-router';
import { Fragment, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ViewStyle } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { parseCurrencyCode } from '@/domain/ledger/money';
import type { Movement } from '@/domain/ledger/ledger';
import type { CurrencyCode, ExactMoney } from '@/domain/ledger/money';
import { incomeWithoutRefunds } from '@/domain/ledger/reimbursements';
import { netWorth } from '@/features/accounts/totals';
import { categoryLook } from '@/features/categories/appearance';
import type { CategoryAppearance } from '@/features/categories/appearance';
import { CategoryEditor } from '@/features/categories/category-editor';
import { needsStarterCategories } from '@/features/categories/starter';
import { StarterCategoriesCard } from '@/features/categories/starter-card';
import type { CategoryEditorTarget } from '@/features/categories/category-editor';
import { actionLook, CategoryTile, tileHeight } from '@/features/categories/category-tile';
import { ReceiveSheet } from '@/features/commitments/receive-sheet';
import { WeeklyCard } from '@/features/alerts/weekly-card';
import { occurrenceHref, upcomingOccurrences } from '@/features/commitments/upcoming';
import { DemoControls } from '@/features/demo/controls';
import { accountAppearance, lookups, movementVisual } from '@/features/insights/rows';
import type { Lookups } from '@/features/insights/rows';
import { flowTotals, inPeriod, monthPeriod, primaryCurrency, totalsByCategory } from '@/features/insights/summary';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today as todayText } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { usePendingDrafts } from '@/features/local-ledger/use-pending-drafts';
import { comparisonLabel, periodPhrase, previousPeriod, resolvePeriod } from '@/features/period/period';
import { useSharedPeriod } from '@/features/period/use-period';
import { accountOptions } from '@/features/pickers/options';
import { useLanguage } from '@/i18n/use-language';
import { Donut } from '@/ui/charts';
import {
  ArchiveStatus, Amount, Button, Card, CardHeader, EmptyState, HeaderIcons, IconBadge, IconButton, IconStack, ListRow, PageHeader, ProgressBar, Screen, Segmented, useLayout,
} from '@/ui/components';
import { axisAmount, dateWithYear, formatAmount, formatCompact, monthLabel, shiftDay, shortDate, shortDayLabel } from '@/ui/format';
import { Icon } from '@/ui/icon';
import { LineChart } from '@/ui/line-chart';
import { sections } from '@/ui/navigation/sections';
import { PeriodControl } from '@/ui/period-picker';
import { FilterChip } from '@/ui/picker';
import { SortableGrid } from '@/ui/sortable';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';

const today = () => parseAccountingDate(todayText());
/** "Everything" for the helpers that need explicit bounds. */
const allTime = { from: '0000-01-01', to: '9999-12-31' };
/** Desktop tiles are at least this wide. */
const desktopTileWidth = 104;
const commitments = sections.find(section => section.id === 'commitments')!;

type Kind = 'expense' | 'income';

export default function HomeScreen() {
  const { t } = useLanguage();
  const { desktop } = useLayout();
  const { state, retry, setState } = useLocalSnapshot();

  return (
    <Screen>
      {(state.status !== 'ready' || !state.snapshot.accounts.length) && (
        <PageHeader title={t('Categorie')} actions={!desktop && (
          <IconButton icon={commitments.icon} label={t(commitments.label)} href="/commitments" />
        )} />
      )}
      {state.status === 'ready' ? <Overview snapshot={state.snapshot} archive={state.archive} refresh={async () => setState({ ...state, snapshot: await state.archive.snapshot() })} /> : (
        <ArchiveStatus status={state.status} onRetry={retry} />
      )}
    </Screen>
  );
}

type TileItem = {
  id: string;
  label: string;
  look: CategoryAppearance;
  amount?: ExactMoney;
  dashed?: boolean;
  muted?: boolean;
  hint?: string;
  onPress: () => void;
};

function Overview({ snapshot, archive, refresh }: { snapshot: LedgerSnapshot; archive: LedgerArchive; refresh: () => Promise<void> }) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const router = useRouter();
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const currency = primaryCurrency(snapshot.accounts, snapshot.preferences.primary_currency);
  const [period, setPeriod] = useSharedPeriod();
  const [account, setAccount] = useState('');
  const [kind, setKind] = useState<Kind>('expense');
  const [editing, setEditing] = useState(false);
  const [editor, setEditor] = useState<CategoryEditorTarget>();
  const [receive, setReceive] = useState(false);
  const [error, setError] = useState(false);
  const pendingDrafts = usePendingDrafts('/');
  const pending = pendingDrafts.length;
  const movements = useMemo(() => snapshot.entries.map(entry => entry.movement), [snapshot.entries]);
  const firstYear = useMemo(() => movements.reduce((first, movement) => Math.min(first, Number(movement.date.slice(0, 4))),
    Number(today().slice(0, 4))), [movements]);

  if (snapshot.accounts.length === 0) {
    return (
      <Card>
        <EmptyState icon="wallet" title={t('Benvenuto in Quadra')}
          body={t('Importa lo storico di 1Money oppure crea il primo conto per iniziare.')}
          action={(
            <View style={styles.emptyActions}>
              <Button label={t('Importa da 1Money')} icon="download" href="/import" />
              <Button label={t('Crea conto')} variant="secondary" href={{ pathname: '/accounts', params: { create: '1' } }} />
              <DemoControls entry welcome />
            </View>
          )} />
      </Card>
    );
  }

  const now = today();
  const selected = snapshot.accounts.find(item => item.id === account);
  const code = parseCurrencyCode(selected?.currency ?? snapshot.preferences.primary_currency ?? currency);
  const entries = movements.filter(m => !account || ('accountId' in m && m.accountId === account));
  const incomeEntries = incomeWithoutRefunds(entries, snapshot.reimbursements);
  const shown = kind === 'income' ? incomeEntries : entries;
  const range = resolvePeriod(period);
  const before = previousPeriod(period, now);
  const totals = totalsByCategory(shown, range ?? allTime, code, kind);
  const total = flowTotals(shown, range, code)[kind];
  const otherKind: Kind = kind === 'expense' ? 'income' : 'expense';
  const otherTotal = flowTotals(kind === 'expense' ? incomeEntries : entries, range, code)[otherKind];
  const previous = before ? flowTotals(shown, before, code)[kind] : undefined;
  const categories = snapshot.categories.filter(c => c.type === kind && !c.archived);
  const archived = snapshot.categories.filter(c => c.type === kind && c.archived);
  const phrase = periodPhrase(period, language, now, t);

  async function reorder(ids: string[]) {
    try { await archive.saveCategoryOrder(ids); setError(false); } catch { setError(true); }
    await refresh();
  }

  function moveTile(id: string, delta: -1 | 1) {
    const ids = tiles.map(tile => tile.id);
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    void reorder(ids);
  }

  const categoryTiles: TileItem[] = categories.map(c => ({
    id: c.id, label: c.name, look: categoryLook(c),
    amount: totals.find(row => row.categoryId === c.id)?.amount ?? { currency: code, minorUnits: 0n },
    hint: editing ? t('Modifica categoria') : t(kind === 'expense' ? 'Nuova spesa' : 'Nuova entrata'),
    onPress: () => editing ? setEditor({ mode: 'edit', id: c.id })
      : router.push({ pathname: '/movement', params: { categoryId: c.id, account } }),
  }));
  const tiles: TileItem[] = editing ? categoryTiles : [
    ...categoryTiles,
    ...(kind === 'income' ? [{ id: 'refund', label: t('Rimborso'), look: actionLook('arrowDown', color.positive), dashed: true,
      onPress: () => setReceive(true) }] : []),
    { id: 'new', label: t('Nuova'), look: actionLook('plus'), dashed: true, hint: t('Nuova categoria'),
      onPress: () => setEditor({ mode: 'create', kind }) },
  ];

  const accountFilter = (
    <FilterChip placeholder={t('Tutti i conti')} title={t('Conto')} icon="wallet" value={account} onChange={setAccount} allLabel={t('Tutti i conti')}
      options={accountOptions(snapshot.accounts, { balances: snapshot.balances, keep: account })} />
  );
  const periodControl = <PeriodControl value={period} onChange={setPeriod} variant="title" firstYear={firstYear} />;

  const header = desktop ? (
    <View style={styles.header}>
      <View style={styles.headerCopy}>{periodControl}</View>
      {accountFilter}
    </View>
  ) : (
    <View style={{ gap: space.sm }}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>{periodControl}</View>
        <HeaderIcons />
      </View>
      <View style={styles.header}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.accountChip}>
          {accountFilter}
        </ScrollView>
        <Button label={t(commitments.label)} icon={commitments.icon} href="/commitments" variant="secondary" compact />
      </View>
    </View>
  );

  const toolbar = (
    <View style={styles.toolbar}>
      <View style={styles.kindSwitch}>
        <Segmented value={kind} onChange={value => setKind(value)}
          options={[{ value: 'expense', label: t('Spese') }, { value: 'income', label: t('Entrate') }]} />
      </View>
      <IconButton icon={editing ? 'check' : 'edit'} filled={editing} label={t(editing ? 'Fine' : 'Modifica categorie')}
        onPress={() => { setEditing(!editing); setError(false); }} />
    </View>
  );

  // The donut holds the only summary: what was spent (or earned), the change and the other flow, one tap away.
  // Every line is always there, empty when it has nothing to say, so "Hai speso" and "Hai incassato" sit at the same height.
  const donut = (size: number) => {
    const roomy = size >= 190;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={t(kind === 'expense' ? 'Entrate' : 'Spese')}
        accessibilityHint={t(kind === 'expense' ? 'Mostra le entrate' : 'Mostra le spese')} onPress={() => setKind(otherKind)}
        style={({ hovered }) => [styles.donut, hovered && { opacity: 0.92 }]}>
        <Donut size={size} thickness={roomy ? 22 : 18} label={t(kind === 'expense' ? 'Spese' : 'Entrate')}
          slices={totals.map(row => ({ key: row.categoryId ?? '', value: row.share, color: categoryLook(snapshot.categories.find(c => c.id === row.categoryId)).color }))}>
          <View style={[styles.donutCenter, { width: size - (roomy ? 56 : 44) }]}>
            <Text numberOfLines={1} style={styles.donutLabel}>{roomy ? t(kind === 'expense' ? 'Hai speso {0}' : 'Hai incassato {0}', phrase)
              : t(kind === 'expense' ? 'Hai speso' : 'Hai incassato')}</Text>
            <Amount value={total} size={roomy ? 26 : 21} dimDecimals />
            <View style={styles.donutLine}>
              {previous ? <Change current={Number(total.minorUnits)} previous={Number(previous.minorUnits)} label={comparisonLabel(period, language, t)} compact={!roomy}
                good={kind === 'expense' ? 'down' : 'up'} /> : null}
            </View>
            <View style={styles.switch}>
              <View style={[styles.switchDot, { backgroundColor: otherKind === 'income' ? color.positive : color.negative }]} />
              {roomy && <Text numberOfLines={1} style={styles.switchText}>{t(otherKind === 'income' ? 'Entrate' : 'Spese')}</Text>}
              <Amount value={otherTotal} size={11.5} style={{ color: color.textSecondary }} />
            </View>
          </View>
        </Donut>
      </Pressable>
    );
  };

  const renderTile = (item: TileItem, style?: ViewStyle) => (
    <CategoryTile label={item.label} look={item.look} amount={item.amount} dashed={item.dashed} muted={item.muted}
      editing={editing && !item.dashed} hint={item.hint} onPress={item.onPress} style={style}
      onMove={editing && !item.dashed && !item.muted ? delta => moveTile(item.id, delta) : undefined}
      moveLabels={{ back: t('Sposta {0} prima', item.label), forward: t('Sposta {0} dopo', item.label) }} />
  );

  // Outside the edit mode the donut sits in the middle of the tiles, on the phone and on desktop alike (1Money's layout).
  // While editing the tiles are a plain grid that can be dragged.
  const grid = !editing ? <DonutGrid tiles={tiles} renderTile={renderTile} donut={donut} desktop={desktop} /> : (
    <TileGrid items={tiles} columns={desktop ? undefined : 4} editing={editing} renderTile={renderTile} onReorder={ids => void reorder(ids)} />
  );

  const archivedTiles: TileItem[] = archived.map(c => ({
    id: c.id, label: c.name, look: categoryLook(c), muted: true, hint: t('Modifica categoria'), onPress: () => setEditor({ mode: 'edit', id: c.id }),
  }));

  const categoriesCard = (
    <Card style={[styles.mainCard, desktop && styles.mainCardDesktop]}>
      {toolbar}
      {editing && (
        <View style={styles.editHint}>
          <Icon name="moveUp" size={14} tint={color.accent} />
          <Text style={[type.caption, { flex: 1 }]}>
            {t(desktop ? 'Trascina le categorie per riordinarle. Tocca una categoria per modificarla.' : 'Tieni premuto e trascina per riordinare. Tocca una categoria per modificarla.')}
          </Text>
        </View>
      )}
      {grid}
      {error && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>{t('Non sono riuscito a spostare la categoria. Riprova.')}</Text>}
      {editing && archivedTiles.length > 0 && (
        <View style={styles.archivedBlock}>
          <Text accessibilityRole="header" style={type.label}>{t('Archiviate')}</Text>
          <TileGrid items={archivedTiles} columns={desktop ? undefined : 4} editing={false} renderTile={renderTile} onReorder={() => undefined} />
        </View>
      )}
    </Card>
  );

  const overlays = (
    <>
      <ReceiveSheet visible={receive} onClose={() => setReceive(false)} snapshot={snapshot} archive={archive} onDone={refresh} />
      <CategoryEditor target={editor} onClose={() => setEditor(undefined)} snapshot={snapshot} archive={archive} onChanged={refresh} />
    </>
  );

  const starter = needsStarterCategories(snapshot) && <StarterCategoriesCard archive={archive} onDone={refresh} />;
  // A brand-new archive shows only the starter card (an empty grid says nothing); once there are movements the
  // grid stays visible with their totals.
  const categoriesShown = starter && movements.length === 0 ? null : categoriesCard;
  if (!desktop) {
    return (
      <View style={styles.stack}>
        {header}
        {pending > 0 && (
          <Link href="/drafts" asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={t('Da rivedere')} style={styles.banner}>
              <IconBadge icon="inbox" tint={color.accent} size={36} />
              <View style={{ flex: 1 }}>
                <Text style={type.bodyStrong}>{pending === 1 ? t('1 pagamento da confermare') : t('{0} pagamenti da confermare', String(pending))}</Text>
                <Text style={type.caption}>{pendingDrafts[0].details.merchant || pendingDrafts[0].details.note || t('Spesa')}</Text>
              </View>
              <Icon name="forward" size={16} tint={color.textSecondary} />
            </Pressable>
          </Link>
        )}
        {starter}
        {categoriesShown}
        <WeeklyCard snapshot={snapshot} />
        <UpcomingCard snapshot={snapshot} limit={3} />
        {overlays}
      </View>
    );
  }

  const latest = [...snapshot.entries].sort((a, b) => b.movement.date.localeCompare(a.movement.date)).slice(0, 8).map(entry => entry.movement);
  return (
    <View style={styles.stack}>
      {header}
      <View style={styles.columns}>
        <View style={[styles.main, styles.stack]}>{starter}{categoriesShown}<WeeklyCard snapshot={snapshot} /></View>
        <View style={styles.side}>
          <BalanceCard snapshot={snapshot} currency={currency} />
          <PaceCard movements={movements} currency={code} />
          <UpcomingCard snapshot={snapshot} limit={4} />
          {pending > 0 && (
            <Card>
              <CardHeader icon="inbox" title={t('Da rivedere')} action={t('Rivedi')} href="/drafts" />
              <View style={styles.flush}>
                {pendingDrafts.slice(0, 3).map(draft => <ListRow key={draft.id} flat icon="inbox" tint={color.accent} title={draft.details.merchant || draft.details.note || t('Spesa')}
                  subtitle={draft.details.date ? shortDate(draft.details.date, language) : undefined}
                  right={draft.details.amount ? <Amount value={draft.details.amount} /> : undefined} href={{ pathname: '/drafts', params: { id: draft.id } }} />)}
              </View>
            </Card>
          )}
        </View>
      </View>
      <LatestCard movements={latest} lookup={lookup} />
      {overlays}
    </View>
  );
}

/**
 * The tiles around the donut: the donut takes the two middle columns of the second and third row, the tiles fill the
 * other cells in order. The number of columns depends on the width and on how many tiles there are, so the rows
 * beside the donut are always full (no empty hole in the middle).
 */
function DonutGrid({ tiles, renderTile, donut, desktop }: {
  tiles: TileItem[];
  renderTile: (item: TileItem, style?: ViewStyle) => ReactNode;
  donut: (size: number) => ReactNode;
  desktop: boolean;
}) {
  const [width, setWidth] = useState(0);
  // Columns: even (the donut needs the middle two), as many as fit, but no more than the tiles can surround.
  const fit = desktop ? Math.floor(width / desktopTileWidth) : 4;
  const surround = Math.floor((tiles.length + 4) / 3);
  const columns = Math.max(4, Math.min(desktop ? 8 : 4, fit, surround) - (Math.min(desktop ? 8 : 4, fit, surround) % 2));
  const cell = width / columns;
  const middle = [columns / 2 - 1, columns / 2];
  let slot = 0;
  const place = (): ViewStyle => {
    while ([1, 2].includes(Math.floor(slot / columns)) && middle.includes(slot % columns)) slot++;
    const current = slot++;
    return { position: 'absolute', left: (current % columns) * cell, top: Math.floor(current / columns) * tileHeight, width: cell };
  };
  const placed = width > 0 ? tiles.map(item => <Fragment key={item.id}>{renderTile(item, place())}</Fragment>) : null;
  const rows = Math.max(4, Math.ceil(slot / columns));
  const size = Math.min(cell * 2 + 6, tileHeight * 2) - 4;
  return (
    <View onLayout={event => setWidth(event.nativeEvent.layout.width)} style={{ height: rows * tileHeight }}>
      {placed}
      {width > 0 && (
        <View style={{ position: 'absolute', top: tileHeight + (tileHeight * 2 - size) / 2, left: middle[0] * cell + (cell * 2 - size) / 2 }}>
          {donut(size)}
        </View>
      )}
    </View>
  );
}

/** Plain grid of tiles; while editing the categories can be dragged into a new order. Columns follow the width on desktop. */
function TileGrid({ items, columns, editing, renderTile, onReorder }: {
  items: TileItem[];
  columns?: number;
  editing: boolean;
  renderTile: (item: TileItem, style?: ViewStyle) => ReactNode;
  onReorder: (ids: string[]) => void;
}) {
  const [width, setWidth] = useState(0);
  const count = columns ?? Math.max(4, Math.min(8, Math.floor(width / desktopTileWidth)));
  return (
    <View onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      {width > 0 && (
        <SortableGrid items={items} keyOf={item => item.id} columns={count} itemHeight={tileHeight} enabled={editing}
          renderItem={item => renderTile(item, styles.fill)} onReorder={onReorder} />
      )}
    </View>
  );
}

/** "↑ 6 % vs novembre": green when the change is good (less spending, more income), red otherwise. */
function Change({ current, previous, label, compact, good }: { current: number; previous: number; label: string; compact?: boolean; good: 'up' | 'down' }) {
  const { language } = useLanguage();
  if (!previous) return null;
  const ratio = (current - previous) / Math.abs(previous) * 100;
  const value = `${ratio > 0 ? '+' : ratio < 0 ? '−' : ''}${formatCompact(Math.abs(ratio), language, 0)} %`;
  const better = good === 'up' ? ratio > 0 : ratio < 0;
  const tint = Math.round(ratio) === 0 ? color.textSecondary : better ? color.positive : color.negative;
  return (
    <View style={[styles.change, { backgroundColor: withAlpha(tint, 0.14) }]}>
      <Icon name={ratio >= 0 ? 'arrowUp' : 'arrowDown'} size={10} tint={tint} />
      <Text numberOfLines={1} style={[styles.changeText, { color: tint }]}>{compact ? value : `${value} ${label}`}</Text>
    </View>
  );
}

function BalanceCard({ snapshot, currency }: { snapshot: LedgerSnapshot; currency: CurrencyCode }) {
  const { t, language } = useLanguage();
  const end = todayText();
  const totals = useMemo(() => netWorth(snapshot, currency, end, 30), [snapshot, currency, end]);
  const change = totals.total.minorUnits - totals.trend[0];
  const dates = totals.trend.map((_, index) => shiftDay(end, index - totals.trend.length + 1));
  return (
    <Card>
      <CardHeader icon="wallet" title={t('Saldo totale')} action={t('Conti')} href="/accounts" />
      <View style={{ gap: 4 }}>
        <Amount value={totals.total} size={32} tone={totals.total.minorUnits < 0 ? 'negative' : undefined} />
        <View style={styles.deltaRow}>
          <View style={[styles.change, { backgroundColor: withAlpha(change >= 0 ? color.positive : color.negative, 0.14) }]}>
            <Icon name={change >= 0 ? 'arrowUp' : 'arrowDown'} size={10} tint={change >= 0 ? color.positive : color.negative} />
            <Text style={[styles.changeText, { color: change >= 0 ? color.positive : color.negative }]}>
              {formatAmount({ currency, minorUnits: change }, language, true)}
            </Text>
          </View>
          <Text style={type.caption}>{t('in 30 giorni')}</Text>
        </View>
      </View>
      <LineChart compact values={totals.trend} dates={dates} height={72} tint={color.accent}
        formatValue={value => formatAmount({ currency, minorUnits: Math.round(value) }, language)}
        formatAxis={value => axisAmount(value, currency, language)}
        formatDate={date => dateWithYear(date, language)}
        accessibilityLabel={t('Grafico del saldo totale degli ultimi 30 giorni')} />
    </Card>
  );
}

/**
 * "Ritmo del mese": where this month's spending is heading. The figure is the expected total at the end of the month
 * (what was spent so far, at the same pace per day); the bar compares it with the whole of last month.
 */
function PaceCard({ movements, currency }: { movements: readonly Movement[]; currency: CurrencyCode }) {
  const { t, language } = useLanguage();
  const end = todayText();
  const month = end.slice(0, 7);
  const days = Number(monthPeriod(month).to.slice(8, 10));
  const day = Number(end.slice(8, 10));
  const spent = Number(flowTotals(movements, { from: `${month}-01`, to: end }, currency).expense.minorUnits);
  const lastMonth = monthPeriod(shiftDay(`${month}-01`, -1).slice(0, 7));
  const previous = Number(flowTotals(movements, lastMonth, currency).expense.minorUnits);
  const average = Math.round(spent / day);
  // The rest of the month at the pace of the last 90 days (rent and bills included), added to what is already spent:
  // a month that starts with the rent is not read as "rent every day".
  const recent = Number(flowTotals(movements, { from: shiftDay(end, -90), to: shiftDay(end, -1) }, currency).expense.minorUnits) / 90;
  const projected = Math.round(spent + recent * (days - day));
  const ratio = previous > 0 ? projected / previous : undefined;
  const tint = ratio === undefined ? color.accent : ratio > 1.05 ? color.negative : ratio < 0.95 ? color.positive : color.warning;
  const money = (minorUnits: number) => ({ currency, minorUnits });
  const lastName = monthLabel(lastMonth.from.slice(0, 7), language, false);
  // Days with spending this month, for the strip of small bars.
  const daily = Array.from({ length: days }, () => 0);
  for (const movement of movements) {
    if (movement.type !== 'expense' || movement.amount.currency !== currency || !inPeriod(movement.date, { from: `${month}-01`, to: end })) continue;
    daily[Number(movement.date.slice(8, 10)) - 1] += movement.amount.minorUnits;
  }
  const peak = Math.max(1, ...daily);
  return (
    <Card>
      <CardHeader icon="flow" title={t('Ritmo del mese')} action={t('Analisi')} href="/analysis" />
      <View style={{ gap: 2 }}>
        <Text style={type.caption}>{t('A fine mese arriverai a')}</Text>
        <Amount value={money(projected)} size={28} />
      </View>
      <View aria-hidden style={styles.paceBars}>
        {daily.map((value, index) => (
          <View key={index} style={[styles.paceBar, {
            height: index >= day ? 3 : Math.max(3, (value / peak) * 34),
            backgroundColor: index >= day ? color.chartMuted : index === day - 1 ? tint : withAlpha(tint, 0.55),
          }]} />
        ))}
      </View>
      <View style={styles.paceFacts}>
        <Fact label={t('Al giorno')} value={formatAmount(money(average), language)} />
        <Fact label={t('Finora')} value={formatAmount(money(spent), language)} />
        <Fact label={lastName} value={previous ? formatAmount(money(previous), language) : t('Niente')} />
      </View>
      {ratio !== undefined && <ProgressBar value={Math.min(1, projected / Math.max(1, previous))} tint={tint} label={t('Spesa prevista rispetto a {0}', lastName)} />}
    </Card>
  );
}

/**
 * "Prossime scadenze": the next scheduled payments and incomes (P2). Each row opens its own occurrence in the calendar,
 * where it can be linked, skipped or changed. Hidden while nothing is scheduled in the next 30 days.
 */
function UpcomingCard({ snapshot, limit }: { snapshot: LedgerSnapshot; limit: number }) {
  const { t, language } = useLanguage();
  const now = todayText();
  const { items, outgoing } = useMemo(() => upcomingOccurrences(snapshot, parseAccountingDate(now)), [snapshot, now]);
  if (!items.length) return null;
  const tomorrow = shiftDay(now, 1);
  const day = (date: string) => date === now ? t('Oggi') : date === tomorrow ? t('Domani') : shortDayLabel(date, language, now.slice(0, 4));
  const out = [...outgoing].map(([currency, minorUnits]) => formatAmount({ currency, minorUnits: -minorUnits }, language, true)).join(' · ');
  const more = items.length - limit;
  return (
    <Card>
      <CardHeader icon="calendar" title={t('Prossime scadenze')} action={t('Calendario')} href="/forecast" />
      {!!out && <Text style={type.caption}>{t('In uscita nei prossimi 30 giorni: {0}', out)}</Text>}
      <View style={styles.flush}>
        {items.slice(0, limit).map(item => {
          const { rule } = item.occurrence;
          const income = rule.kind === 'income';
          return (
            <ListRow key={item.occurrence.id} flat icon={rule.subscription_months ? 'subscription' : income ? 'arrowDown' : 'calendar'}
              tint={income ? color.positive : color.accent} title={rule.name}
              subtitle={`${day(item.occurrence.date)} · ${item.account.name}${rule.estimated ? ` · ${t('Stimata')}` : ''}`}
              right={<Amount value={item.amount} signed tone={income ? 'positive' : undefined} />} href={occurrenceHref(item)} />
          );
        })}
      </View>
      {more > 0 && <Text style={type.caption}>{more === 1 ? t('Altra 1 scadenza nel calendario') : t('Altre {0} scadenze nel calendario', String(more))}</Text>}
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text numberOfLines={1} style={type.caption}>{label}</Text>
      <Text numberOfLines={1} style={styles.factValue}>{value}</Text>
    </View>
  );
}

/** The latest movements as a wide table: what, category, account, day and amount each in its own column. */
function LatestCard({ movements, lookup }: { movements: Movement[]; lookup: Lookups }) {
  const { t, language } = useLanguage();
  const year = todayText().slice(0, 4);
  return (
    <Card>
      <CardHeader icon="list" title={t('Ultimi movimenti')} action={t('Vedi tutti')} href="/movements" />
      {movements.length === 0 ? <EmptyState icon="list" title={t('Nessun movimento registrato.')} /> : (
        <View>
          <View style={[styles.tableRow, styles.tableHead]}>
            <Text style={[styles.th, styles.colTitle]}>{t('Movimento')}</Text>
            <Text style={[styles.th, styles.colCategory]}>{t('Categoria')}</Text>
            <Text style={[styles.th, styles.colAccount]}>{t('Conto')}</Text>
            <Text style={[styles.th, styles.colDate]}>{t('Data')}</Text>
            <Text style={[styles.th, styles.colAmount]}>{t('Importo')}</Text>
          </View>
          {movements.map((movement, index) => {
            const visual = movementVisual(movement, lookup, t);
            const editable = movement.type !== 'opening' && movement.type !== 'adjustment';
            const accountName = movement.type === 'transfer'
              ? `${lookup.accounts.get(movement.fromAccountId)?.name ?? '?'} → ${lookup.accounts.get(movement.toAccountId)?.name ?? '?'}`
              : lookup.accounts.get(movement.accountId)?.name ?? '?';
            const account = movement.type === 'transfer' ? lookup.accounts.get(movement.fromAccountId) : lookup.accounts.get(movement.accountId);
            const accountLook = account ? accountAppearance(account) : undefined;
            const value = movement.type === 'transfer' ? movement.fromAmount
              : movement.type === 'expense' ? { ...movement.amount, minorUnits: -movement.amount.minorUnits } : movement.amount;
            const tone = movement.type === 'expense' ? 'negative' : movement.type === 'income' ? 'positive' : undefined;
            const row = (hovered: boolean) => (
              <View style={[styles.tableRow, index > 0 && styles.tableDivider, hovered && styles.tableHover]}>
                <View style={[styles.colTitle, styles.cellRow]}>
                  {visual.icons ? <IconStack items={visual.icons} base={hovered ? color.surfaceRaised : color.surface} />
                    : <IconBadge icon={visual.icon} tint={visual.tint} size={34} />}
                  <Text numberOfLines={1} style={[type.bodyStrong, { flexShrink: 1 }]}>{visual.title}</Text>
                </View>
                <View style={[styles.colCategory, styles.cellRow]}>
                  {visual.categoryText ? (
                    <>
                      <View style={[styles.dot, { backgroundColor: visual.tint }]} />
                      <Text numberOfLines={1} style={[type.body, { flexShrink: 1 }]}>{visual.categoryText}</Text>
                    </>
                  ) : movement.type === 'transfer' ? null : <Text numberOfLines={1} style={[type.body, { color: color.textMuted }]}>{t('Senza categoria')}</Text>}
                </View>
                <View style={[styles.colAccount, styles.cellRow]}>
                  {accountLook && <Icon name={accountLook.icon} size={15} tint={accountLook.color} />}
                  <Text numberOfLines={1} style={[type.body, { color: color.textSecondary, flexShrink: 1 }]}>{accountName}</Text>
                </View>
                <Text numberOfLines={1} style={[type.body, styles.colDate, { color: color.textSecondary }]}>{dateWithYear(movement.date, language, year)}</Text>
                <View style={styles.colAmount}><Amount value={value} signed={movement.type !== 'transfer'} tone={tone} /></View>
              </View>
            );
            return editable ? (
              <Link key={movement.id} href={{ pathname: '/movement', params: { id: movement.id } }} asChild>
                <Pressable accessibilityRole="link" accessibilityLabel={visual.title}>{({ hovered }) => row(!!hovered)}</Pressable>
              </Link>
            ) : <Fragment key={movement.id}>{row(false)}</Fragment>;
          })}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headerCopy: { flex: 1, minWidth: 0, flexDirection: 'row' },
  accountChip: { flex: 1 },
  mainCard: { gap: space.lg },
  mainCardDesktop: { paddingHorizontal: space.xxl, paddingTop: space.xxl + 4, paddingBottom: space.xl },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  kindSwitch: { width: 224, flexShrink: 1 },
  donut: { borderRadius: radius.round },
  donutCenter: { alignItems: 'center', gap: 3 },
  donutLabel: { fontFamily: font.medium, fontSize: 12, color: color.textSecondary, textAlign: 'center' },
  donutLine: { height: 22, justifyContent: 'center' },
  editHint: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm,
    borderRadius: radius.inset, backgroundColor: color.surfaceRaised },
  archivedBlock: { gap: space.sm, paddingTop: space.md },
  fill: { flex: 1 },
  change: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 22, paddingHorizontal: 8, borderRadius: radius.pill, maxWidth: '100%' },
  changeText: { fontFamily: font.semibold, fontSize: 11.5 },
  switch: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2, paddingHorizontal: 10, minHeight: 24, borderRadius: radius.pill,
    backgroundColor: color.surfaceRaised, maxWidth: '100%' },
  switchDot: { width: 6, height: 6, borderRadius: 3 },
  switchText: { fontFamily: font.semibold, fontSize: 11.5, color: color.textSecondary },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.surface,
    borderWidth: 1, borderColor: color.border },
  columns: { flexDirection: 'row', alignItems: 'stretch', gap: space.lg },
  main: { flex: 1, minWidth: 0 },
  side: { width: 320, gap: space.lg },
  flush: { marginHorizontal: -10 },
  emptyActions: { gap: 8, alignSelf: 'stretch', marginTop: 8 },
  deltaRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  paceBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 34 },
  paceBar: { flex: 1, borderRadius: 2 },
  paceFacts: { flexDirection: 'row', gap: space.sm },
  fact: { flex: 1, minWidth: 0, gap: 2 },
  factValue: { fontFamily: font.semibold, fontSize: 13.5, color: color.text, fontVariant: ['tabular-nums'] },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 54, paddingHorizontal: space.sm, borderRadius: radius.row },
  tableHead: { minHeight: 32 },
  th: { fontFamily: font.semibold, fontSize: 11.5, letterSpacing: 0.3, textTransform: 'uppercase', color: color.textMuted },
  tableDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border },
  tableHover: { backgroundColor: color.surfaceRaised },
  cellRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minWidth: 0 },
  colTitle: { flex: 2.2 },
  colCategory: { flex: 1.4 },
  colAccount: { flex: 1.6 },
  colDate: { width: 96 },
  colAmount: { width: 130, alignItems: 'flex-end', textAlign: 'right' },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
