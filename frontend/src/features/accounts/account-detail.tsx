import { Link } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { accountHistoryDays } from './portfolio';
import { firstAccountDate, investmentSummary, investmentValueSeries, isInvestmentAccount, paidOn } from '@/domain/ledger/investments';
import type { LedgerAccount, Movement } from '@/domain/ledger/ledger';
import { moneyFromMinorUnits } from '@/domain/ledger/money';
import { accountAppearance, lookups, movementVisual } from '@/features/insights/rows';
import type { Lookups } from '@/features/insights/rows';
import { accountBalanceHistory } from '@/features/local-ledger/account-balance-history';
import { AccountEditor } from '@/features/local-ledger/account-editor';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today } from '@/features/local-ledger/presentation';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import {
  ActionButton, Amount, Button, Card, CardHeader, ConfirmDialog, EmptyState, IconBadge, IconButton, ListRow, PageHeader, Screen, useLayout, Confirmed,
} from '@/ui/components';
import { axisAmount, dateWithYear, dayLabel, formatAmount, shiftDay, shortDate } from '@/ui/format';
import { LineChart } from '@/ui/line-chart';
import { Icon } from '@/ui/icon';
import { color, elevation, font, kpiGradients, kpiInk, radius, size, space, type, withAlpha } from '@/ui/theme';

import { BalanceSheet } from './balance-sheet';
import { percentLabel, remainingLabel } from './investment-format';
import { accountKind, kindLabels } from './totals';
import { ValuationSheet } from './valuation-sheet';

type Range = '1M' | '3M' | '6M' | '1A' | '3A' | 'all';
const ranges: { key: Range; label: string; days?: number }[] = [
  { key: '1M', label: '1M', days: 30 }, { key: '3M', label: '3M', days: 91 }, { key: '6M', label: '6M', days: 182 },
  { key: '1A', label: '1A', days: 365 }, { key: '3A', label: '3A', days: 1096 }, { key: 'all', label: 'Tutto' },
];
const rangeNames: Record<Range, string> = {
  '1M': 'Ultimi 30 giorni', '3M': 'Ultimi 3 mesi', '6M': 'Ultimi 6 mesi', '1A': 'Ultimo anno', '3A': 'Ultimi 3 anni', all: 'Da sempre',
};

/**
 * Account page (iPhone and desktop): back, the balance with its change this month, the round actions, the balance
 * chart with the period choice, money in and out over the same period, the latest movements, the account's details.
 * Desktop: the balance and the chart side by side on top, then movements on the left and the context on the right.
 * Everything comes from the snapshot already in memory: no loading state of its own.
 */
export function AccountDetail({ account, snapshot, archive, refresh, back, openBalance }: {
  account: LedgerAccount;
  snapshot: LedgerSnapshot;
  archive: LedgerArchive;
  refresh: () => Promise<void>;
  back: () => void;
  /** Opens the "Bilancio" sheet at once (`/account?id=…&balance=1`, after an import). */
  openBalance?: boolean;
}) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const [editor, setEditor] = useState({ open: false, count: 0 });
  const [balancing, setBalancing] = useState(!!openBalance);
  const [valuing, setValuing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [period, setPeriod] = useState<Range>('6M');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const investment = isInvestmentAccount(account);
  const look = accountAppearance(account);
  const balance = snapshot.balances.get(account.id) ?? moneyFromMinorUnits(0, account.currency);
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const entries = useMemo(() => snapshot.entries
    .filter(({ movement }) => movement.type === 'transfer'
      ? movement.fromAccountId === account.id || movement.toAccountId === account.id
      : movement.accountId === account.id)
    .sort((a, b) => b.movement.date.localeCompare(a.movement.date)), [snapshot.entries, account.id]);

  const end = today();
  const first = firstAccountDate(account.id, entries[entries.length - 1]?.movement.date, investment ? snapshot.valuations : []);
  const allDays = accountHistoryDays(first, end, investment);
  // Ranges longer than the account's history are not offered; "Tutto" always is.
  const offered = ranges.filter(item => !item.days || item.days < allDays || (!investment && item.key === '1M'));
  const range = offered.some(item => item.key === period) ? period : 'all';
  const days = Math.min(allDays, ranges.find(item => item.key === range)?.days ?? allDays);
  const history = useMemo(() => {
    const points = accountBalanceHistory(snapshot, entries, [account.id], end, days).get(account.id) ?? [];
    if (!investment) return points;
    // An investment account's line is its value: the latest valuation plus the deposits made after it.
    const movements = snapshot.entries.map(entry => entry.movement);
    const refs = new Map(snapshot.accounts.map(item => [item.id, item]));
    return investmentValueSeries(snapshot.valuations.filter(item => item.account_id === account.id), points, date => paidOn(account.id, movements, refs, date));
  }, [snapshot, entries, account.id, end, days, investment]);
  const summary = useMemo(() => investment ? investmentSummary({
    account, valuations: snapshot.valuations, movements: snapshot.entries.map(entry => entry.movement),
    accounts: new Map(snapshot.accounts.map(item => [item.id, item])), asOf: end,
  }) : undefined, [investment, account, snapshot, end]);
  // Change since the last day of the previous month, whatever the chart period is.
  const sinceMonthStart = useMemo(() => {
    const points = accountBalanceHistory(snapshot, entries, [account.id], end, Number(end.slice(8)) + 1).get(account.id) ?? [];
    return points.length ? balance.minorUnits - points[0].value : 0;
  }, [snapshot, entries, account.id, end, balance.minorUnits]);
  const flows = useMemo(() => periodFlows(entries.map(entry => entry.movement), account.id, shiftDay(end, -(days - 1)), end), [entries, account.id, end, days]);

  async function update(change: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await change();
      await refresh();
    } catch {
      setError(t('Impossibile aggiornare il conto.'));
    } finally {
      setBusy(false);
    }
  }

  // Transfers between accounts open the add card on "transfer": top up pulls from another account, withdraw sends to cash.
  const others = snapshot.accounts.filter(item => item.id !== account.id && !item.archived);
  const preferredSource = others.find(item => item.id === snapshot.preferences.default_account) ?? others[0];
  const transfer = (params: { from?: string; to?: string }) => ({
    pathname: '/movement' as const, params: { kind: 'transfer', origin: 'account', ...params },
  });
  const money = (minorUnits: number) => moneyFromMinorUnits(minorUnits, account.currency);
  const kind = t(kindLabels[accountKind(account)]);
  // "nel totale" is already said above the balance ("Saldo · conta nel totale"): the subtitle does not repeat it.
  // The type under the name, unless the name already says it ("Carta", "Contanti").
  const subtitle = account.archived ? t('{0}, archiviato', kind) : kind.toLowerCase() === account.name.trim().toLowerCase() ? undefined : kind;
  const openEditor = () => setEditor(current => ({ open: true, count: current.count + 1 }));

  // ── Hero: the balance (or the value of an investment) with its change.
  const align = desktop ? 'flex-start' : 'center';
  const tone = sinceMonthStart > 0 ? color.positive : sinceMonthStart < 0 ? color.negative : color.textSecondary;
  const gainTone = summary && summary.gain > 0 ? color.positive : color.textSecondary;
  const hero = (
    <View style={[styles.hero, { alignItems: align }]}>
      <View style={[styles.heroLabel, !desktop && { flexDirection: 'column' }]}>
        <IconBadge icon={look.icon} tint={look.color} size={desktop ? 36 : 48} />
        <Text style={type.label}>{summary ? t('Valore oggi') : t('Saldo attuale')}</Text>
        {!summary && account.includeInTotal === 0 && <View style={styles.outPill}><Text style={styles.outText}>{t('Fuori dal totale')}</Text></View>}
      </View>
      <Amount value={summary ? money(summary.value) : balance} size={desktop ? 52 : 46} tone={!summary && balance.minorUnits < 0 ? 'negative' : undefined}
        style={!desktop ? { textAlign: 'center' } : undefined} />
      {summary ? (
        <>
          <Text style={[type.caption, !desktop && { textAlign: 'center' }]}>
            {t('Versato')} <Text style={styles.strong}>{formatAmount(money(summary.paid), language)}</Text>
            {summary.valuedOn ? `, ${t('valore del {0}', shortDate(summary.valuedOn, language))}` : `, ${t('conta quanto hai versato')}`}
          </Text>
          <View style={[styles.pill, { backgroundColor: withAlpha(gainTone, 0.14) }]}>
            <Icon name={summary.gain >= 0 ? 'arrowUp' : 'arrowDown'} size={12} tint={gainTone} />
            <Text style={[styles.pillText, { color: gainTone }]}>
              {formatAmount(money(summary.gain), language, true)}{summary.gainBasisPoints === null ? '' : ` (${percentLabel(summary.gainBasisPoints, language)})`} {t('lordo')}
            </Text>
          </View>
        </>
      ) : (
        <View style={[styles.pill, { backgroundColor: withAlpha(tone, 0.14) }]}>
          {sinceMonthStart !== 0 && <Icon name={sinceMonthStart > 0 ? 'arrowUp' : 'arrowDown'} size={12} tint={tone} />}
          <Text style={[styles.pillText, { color: tone }]}>{t('{0} questo mese', formatAmount(money(sinceMonthStart), language, true))}</Text>
        </View>
      )}
    </View>
  );

  // ── Round actions. "Modifica" lives in the header, so it is not repeated here.
  const disabledTransfer = !others.length || account.archived;
  const favorite = <ActionButton icon="star" label={t('Preferito')} active={!!account.favorite} disabled={busy}
    onPress={() => void update(() => archive.setAccountFavorite(account.id, !account.favorite))} />;
  const actionItems = investment ? [
    <ActionButton key="in" icon="plus" label={t('Versa')} disabled={disabledTransfer} href={transfer({ from: preferredSource?.id, to: account.id })} />,
    <ActionButton key="out" icon="transfer" label={t('Preleva')} disabled={disabledTransfer} href={transfer({ from: account.id, to: preferredSource?.id })} />,
    <ActionButton key="value" icon="chartUp" label={t('Aggiorna valore')} disabled={account.archived} onPress={() => setValuing(true)} />,
    <View key="fav">{favorite}</View>,
  ] : [
    // One way per job: + records an expense or income here, Trasferisci moves money to or from another account.
    <ActionButton key="add" icon="plus" label={t('Aggiungi')} disabled={account.archived}
      href={{ pathname: '/movement', params: { account: account.id, origin: 'account' } }} />,
    <ActionButton key="move" icon="transfer" label={t('Trasferisci')} disabled={disabledTransfer} href={transfer({ from: account.id })} />,
    <ActionButton key="balance" icon="balance" label={t('Bilancio')} onPress={() => setBalancing(true)} />,
    <View key="fav">{favorite}</View>,
  ];
  const actions = (
    <View style={[styles.actions, desktop && styles.actionsDesktop]}>
      {actionItems.map(item => <View key={item.key} style={desktop ? styles.actionDesktop : styles.action}>{item}</View>)}
    </View>
  );

  // ── Balance chart with the period choice, its real values on the axes and the figures of the period under it.
  const values = history.map(point => point.value);
  const money0 = (minorUnits: number) => moneyFromMinorUnits(Math.round(minorUnits), account.currency);
  const year = end.slice(0, 4);
  const stats = values.length ? {
    high: Math.max(...values), low: Math.min(...values),
    average: values.reduce((sum, value) => sum + value, 0) / values.length, change: values[values.length - 1] - values[0],
  } : undefined;
  const chart = (
    <View style={{ gap: space.md }}>
      <View style={styles.chartHead}>
        <Text style={type.cardTitle}>{t(rangeNames[range])}</Text>
        {offered.length > 1 && <View accessibilityRole="tablist" style={styles.periods}>
          {offered.map(item => (
            <Pressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected: item.key === range }} onPress={() => setPeriod(item.key)}
              style={({ hovered }) => [styles.period, hovered && item.key !== range && styles.periodHover, item.key === range && styles.periodSelected]}>
              <Text style={[styles.periodText, item.key === range && { color: color.text }]}>{t(item.label)}</Text>
            </Pressable>
          ))}
        </View>}
      </View>
      {investment && first && first <= end && history.length > 0 && (
        <Text style={type.caption}>
          {days === 1 ? t('1 giorno osservato') : t('{0} giorni osservati', days)} · {dateWithYear(history[0].date, language, '')}
          {days > 1 && ` – ${dateWithYear(end, language, '')}`}
        </Text>
      )}
      <LineChart values={values} dates={history.map(point => point.date)} tint={look.color} height={desktop ? 230 : 170}
        formatValue={value => formatAmount(money0(value), language)}
        formatAxis={value => axisAmount(value, account.currency, language)}
        formatDate={(date, long) => long ? `${dayLabel(date, language)} ${date.slice(0, 4)}` : dateWithYear(date, language, days > 330 ? '' : year)}
        accessibilityLabel={t('Grafico del saldo del conto')} />
      {stats && (
        <View style={styles.stats}>
          <Stat label={t('Variazione')} value={formatAmount(money0(stats.change), language, true)}
            tint={stats.change > 0 ? color.positive : stats.change < 0 ? color.negative : undefined} />
          <Stat label={t('Massimo')} value={formatAmount(money0(stats.high), language)} />
          <Stat label={t('Minimo')} value={formatAmount(money0(stats.low), language)} />
          <Stat label={t('Media')} value={formatAmount(money0(stats.average), language)} />
        </View>
      )}
    </View>
  );

  // ── Money in and out over the chart's period.
  const flowRows = (investment ? [
    { key: 'in', label: t('Versamenti'), value: flows.transferIn, tint: color.positive, sign: 1 },
    { key: 'out', label: t('Prelievi'), value: flows.transferOut, tint: color.text, sign: -1 },
  ] : [
    { key: 'income', label: t('Entrate'), value: flows.income, tint: color.positive, sign: 1 },
    { key: 'expense', label: t('Uscite'), value: flows.expense, tint: color.negative, sign: -1 },
    ...(flows.transferIn ? [{ key: 'in', label: t('Trasferimenti ricevuti'), value: flows.transferIn, tint: color.text, sign: 1 }] : []),
    ...(flows.transferOut ? [{ key: 'out', label: t('Trasferimenti inviati'), value: flows.transferOut, tint: color.text, sign: -1 }] : []),
  ]);
  const flowCard = (
    <Card>
      <CardHeader title={t('Entrate e uscite')} right={<Text style={type.caption}>{t(rangeNames[range])}</Text>} />
      <View style={desktop ? undefined : styles.flowTiles}>
        {flowRows.map(item => desktop ? (
          <View key={item.key} style={styles.flowRow}>
            <View style={[styles.flowDot, { backgroundColor: item.tint }]} />
            <Text style={[type.body, { flex: 1 }]}>{item.label}</Text>
            <Amount value={money(item.sign * item.value)} signed={item.value !== 0} tone={item.sign > 0 && item.value > 0 ? 'positive' : undefined} />
          </View>
        ) : (
          <View key={item.key} style={styles.flowTile}>
            <Text numberOfLines={1} style={type.caption}>{item.label}</Text>
            <Amount value={money(item.sign * item.value)} size={17} signed={item.value !== 0} tone={item.sign > 0 && item.value > 0 ? 'positive' : undefined} />
          </View>
        ))}
      </View>
      <Text style={type.caption}>
        {flows.count === 1 ? t('1 movimento nel periodo') : t('{0} movimenti nel periodo', String(flows.count))}
      </Text>
    </Card>
  );

  // ── Investments: maturity, how to read the figures, written values.
  const maturity = summary?.maturity;
  const valuations = snapshot.valuations.filter(item => item.account_id === account.id).sort((a, b) => b.date.localeCompare(a.date));
  const extras = investment && summary ? (
    <>
      {maturity && (maturity.date || maturity.amount !== null) && (
        <View style={styles.maturity}>
          <Text style={styles.maturityLabel}>{maturity.date ? t('A scadenza il {0}', dateWithYear(maturity.date, language, end.slice(0, 4))) : t('A scadenza')}</Text>
          {maturity.amount !== null && <Amount value={money(maturity.amount)} size={30} dim={false} style={{ color: kpiInk.text }} />}
          {maturity.remaining && <Text style={styles.maturityNote}>{maturity.remaining.past ? t('scaduto') : t('tra {0}', remainingLabel(maturity.remaining, t))}</Text>}
          {maturity.gain !== null && (
            <Text style={styles.maturityNote}>{t('Guadagno previsto {0} sul versato, lordo', formatAmount(money(maturity.gain), language, true))}</Text>
          )}
          <Text style={styles.maturityNote}>{t('Una tua previsione: non entra in nessun totale.')}</Text>
        </View>
      )}
      <Card style={styles.listCard}>
        <View style={{ paddingHorizontal: space.sm }}>
          <CardHeader title={t('Valori scritti')} right={<IconButton icon="plus" label={t('Aggiorna valore')} onPress={() => setValuing(true)} />} />
        </View>
        {!valuations.length && <Text style={[type.caption, { padding: space.lg }]}>{t('Nessun valore ancora: l’investimento conta quanto hai versato.')}</Text>}
        {valuations.map(item => (
          <ListRow key={item.date} flat icon="calendar" title={dayLabel(item.date, language)}
            right={(
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Amount value={money(item.value_minor)} />
                <Confirmed title={t('Eliminare il valore del {0}?', shortDate(item.date, language))} confirmLabel={t('Elimina')}
                  body={t('L’investimento torna a contare il valore scritto prima.')}
                  onConfirm={() => void update(() => archive.deleteValuation(account.id, item.date))}>
                  {ask => <IconButton icon="close" label={t('Elimina il valore del {0}', shortDate(item.date, language))} disabled={busy} onPress={ask} />}
                </Confirmed>
              </View>
            )} />
        ))}
      </Card>
      <Card>
        <CardHeader title={t('Come si legge')} />
        {[
          [t('Versato'), t('I soldi che hai messo e tolto con trasferimenti. Si aggiorna da solo.')],
          [t('Valore oggi'), t('L’ultimo valore che hai scritto, più i versamenti fatti dopo. Senza valore conta quanto hai versato.')],
          [t('Guadagno lordo'), t('Valore meno versato, prima di tasse e commissioni. Non è realizzato finché non incassi.')],
        ].map(([title, body]) => (
          <View key={title} style={{ gap: 2, paddingVertical: space.xs }}>
            <Text style={type.bodyStrong}>{title}</Text>
            <Text style={type.caption}>{body}</Text>
          </View>
        ))}
      </Card>
    </>
  ) : null;

  // ── Latest movements of the account.
  const shown = entries.slice(0, desktop ? 20 : 10);
  const list = (
    <Card style={styles.listCard}>
      <View style={{ paddingHorizontal: space.sm }}>
        <CardHeader title={t(investment ? 'Versamenti e prelievi' : 'Ultimi movimenti')} right={(
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            {entries.length > 0 && <Link href={{ pathname: '/movements', params: { account: account.id, period: 'all' } }} style={styles.all}>{t('Vedi tutti')}</Link>}
          </View>
        )} />
      </View>
      {!shown.length && <View style={{ padding: space.lg }}><EmptyState icon="list" title={t('Nessun movimento registrato.')}
        body={t('Con Bilancio scrivi il saldo che hai davvero: Quadra parte da lì.')}
        action={<Button label={t('Bilancio')} variant="secondary" compact onPress={() => setBalancing(true)} />} /></View>}
      {shown.length > 0 && (
        <View>
          {shown.map(({ movement }, index) => (
            <View key={movement.id}>
              {shown[index - 1]?.movement.date !== movement.date && <Text style={styles.day}>{dayLabel(movement.date, language)}</Text>}
              <AccountMovementRow movement={movement} lookup={lookup} accountId={account.id} />
            </View>
          ))}
        </View>
      )}
    </Card>
  );

  // ── Details of the account and archive.
  const details = (
    <Card>
      <CardHeader title={t('Dettagli')} />
      <View>
        {[
          [t('Tipo'), kind],
          [t('Valuta'), account.currency],
          [t('Nel saldo totale'), t(account.includeInTotal === 0 ? 'No' : 'Sì')],
          [t('Movimenti'), String(entries.length)],
          ...(first ? [[t('Dal'), dayLabel(first, language)]] : []),
        ].map(([label, value]) => (
          <View key={label} style={styles.detailRow}>
            <Text style={type.caption}>{label}</Text>
            <Text numberOfLines={1} style={[type.body, { flexShrink: 1, textAlign: 'right' }]}>{value}</Text>
          </View>
        ))}
      </View>
      {!!account.description?.trim() && <Text style={type.body}>{account.description}</Text>}
      {!!error && <Text accessibilityRole="alert" style={{ color: color.negative, fontFamily: font.regular }}>{error}</Text>}
      {account.archived
        ? <Button label={t('Riattiva conto')} icon="inbox" variant="secondary" compact disabled={busy} onPress={() => void update(() => archive.setAccountArchived(account.id, false))} />
        : <Button label={t('Archivia conto')} icon="inbox" variant="danger" compact disabled={busy} onPress={() => setConfirmArchive(true)} />}
    </Card>
  );

  const overlays = (
    <>
      <BalanceSheet visible={balancing} onClose={() => setBalancing(false)} account={account} snapshot={snapshot} archive={archive}
        onDone={async () => { setBalancing(false); await refresh(); }} />
      {valuing && <ValuationSheet account={account} snapshot={snapshot} archive={archive} onClose={() => setValuing(false)}
        onSaved={async () => { await refresh(); setValuing(false); }} />}
      {editor.count > 0 && <AccountEditor key={editor.count} visible={editor.open} account={account} snapshot={snapshot} archive={archive}
        close={() => setEditor(current => ({ ...current, open: false }))}
        saved={async () => { await refresh(); setEditor(current => ({ ...current, open: false })); }} />}
      <ConfirmDialog visible={confirmArchive} onClose={() => setConfirmArchive(false)} icon="inbox" busy={busy}
        title={t('Archiviare {0}?', account.name)} confirmLabel={t('Archivia')}
        body={t('Il conto esce dalle liste e dal saldo totale. I movimenti restano e puoi riattivarlo quando vuoi.')}
        onConfirm={() => { setConfirmArchive(false); void update(() => archive.setAccountArchived(account.id, true)); }} />
    </>
  );

  const editAction = desktop
    ? <Button label={t('Modifica')} icon="edit" variant="secondary" compact onPress={openEditor} />
    : <IconButton icon="edit" label={t('Modifica')} onPress={openEditor} />;
  const header = <PageHeader title={account.name} subtitle={subtitle} back={back} actions={editAction} />;

  if (!desktop) {
    return (
      <Screen tabBar={false}>
        {header}
        {hero}
        {actions}
        <Card>{chart}</Card>
        {flowCard}
        {extras}
        {list}
        {details}
        {overlays}
      </Screen>
    );
  }
  return (
    <Screen tabBar={false}>
      {header}
      <Card style={styles.top}>
        {hero}
        <View style={styles.topActions}>{actions}</View>
      </Card>
      <Card style={styles.chartCard}>{chart}</Card>
      <View style={styles.columns}>
        <View style={styles.main}>{list}</View>
        <View style={styles.side}>
          {flowCard}
          {extras}
          {details}
        </View>
      </View>
      {overlays}
    </Screen>
  );
}

/** Money in and out of one account between two days (in the account's currency, minor units). */
function periodFlows(movements: readonly Movement[], accountId: string, from: string, to: string) {
  const result = { income: 0, expense: 0, transferIn: 0, transferOut: 0, count: 0 };
  for (const movement of movements) {
    if (movement.date < from || movement.date > to) continue;
    if (movement.type === 'transfer') {
      if (movement.fromAccountId === accountId) result.transferOut += movement.fromAmount.minorUnits;
      if (movement.toAccountId === accountId) result.transferIn += movement.toAmount.minorUnits;
    } else if (movement.type === 'income') result.income += movement.amount.minorUnits;
    else if (movement.type === 'expense') result.expense += movement.amount.minorUnits;
    else continue;
    result.count += 1;
  }
  return result;
}

/** Movement row inside one account: the account's name is not repeated in every row (AUDIT DET-04). */
function AccountMovementRow({ movement, lookup, accountId }: { movement: Movement; lookup: Lookups; accountId: string }) {
  const { t } = useLanguage();
  const visual = movementVisual(movement, lookup, t);
  const editable = movement.type !== 'opening' && movement.type !== 'adjustment';
  let right;
  let subtitle: string | undefined;
  if (movement.type === 'transfer') {
    const outgoing = movement.fromAccountId === accountId;
    const other = lookup.accounts.get(outgoing ? movement.toAccountId : movement.fromAccountId)?.name ?? '?';
    subtitle = t(outgoing ? 'Verso {0}' : 'Da {0}', other);
    right = outgoing
      ? <Amount value={{ ...movement.fromAmount, minorUnits: -movement.fromAmount.minorUnits }} signed />
      : <Amount value={movement.toAmount} signed tone="positive" />;
  } else {
    const value = movement.type === 'expense' ? { ...movement.amount, minorUnits: -movement.amount.minorUnits } : movement.amount;
    subtitle = visual.categoryText && movement.note?.trim() ? visual.categoryText : undefined;
    right = <Amount value={value} signed tone={value.minorUnits > 0 ? 'positive' : undefined} />;
  }
  return (
    <ListRow flat icon={visual.icon} icons={visual.icons} tint={visual.tint} title={visual.title} subtitle={subtitle} right={right}
      href={editable ? { pathname: '/movement', params: { id: movement.id } } : undefined} />
  );
}

/** One figure under the chart: a small label and the value. */
function Stat({ label, value, tint }: { label: string; value: string; tint?: string }) {
  return (
    <View style={styles.stat}>
      <Text numberOfLines={1} style={type.caption}>{label}</Text>
      <Text numberOfLines={1} style={[styles.statValue, tint ? { color: tint } : null]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chartHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, flexWrap: 'wrap' },
  periods: { flexDirection: 'row', gap: 2, padding: 3, borderRadius: radius.pill, backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border },
  period: { minWidth: size.tap, height: size.tap, paddingHorizontal: space.sm, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  periodHover: { backgroundColor: color.surfacePressed },
  periodSelected: { backgroundColor: color.surfacePressed, boxShadow: elevation.card },
  periodText: { fontFamily: font.semibold, fontSize: 12.5, color: color.textSecondary },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stat: { flexGrow: 1, flexBasis: 120, gap: 2, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.inset, backgroundColor: color.surfaceInset,
    borderWidth: 1, borderColor: color.border },
  statValue: { fontFamily: font.semibold, fontSize: 14.5, color: color.text, fontVariant: ['tabular-nums'] },
  top: { flexDirection: 'row', gap: space.xxxl, padding: space.xxl, alignItems: 'center', justifyContent: 'space-between' },
  topActions: { flexShrink: 0 },
  chartCard: { padding: space.xl },
  outPill: { height: 22, paddingHorizontal: 8, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: color.surfaceRaised },
  outText: { fontFamily: font.semibold, fontSize: 11.5, color: color.textSecondary },
  columns: { flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' },
  main: { flex: 1, minWidth: 0, gap: space.lg },
  side: { width: 360, gap: space.lg },
  hero: { gap: 8, paddingVertical: space.xs },
  heroLabel: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  strong: { fontFamily: font.medium, color: color.text },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, paddingHorizontal: 9, borderRadius: radius.pill },
  pillText: { fontFamily: font.semibold, fontSize: 12 },
  actions: { flexDirection: 'row', justifyContent: 'space-between' },
  actionsDesktop: { justifyContent: 'flex-end', gap: space.xl },
  action: { flex: 1, alignItems: 'center' },
  actionDesktop: { alignItems: 'center', minWidth: 60 },
  flowTiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  flowTile: { flexGrow: 1, flexBasis: '45%', gap: 4, padding: space.md, borderRadius: radius.inset, backgroundColor: color.surfaceInset },
  flowRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 7 },
  flowDot: { width: 8, height: 8, borderRadius: 4 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md, paddingVertical: 7 },
  maturity: { gap: 4, padding: space.lg, borderRadius: radius.card, backgroundColor: kpiGradients.invest[1] },
  maturityLabel: { fontFamily: font.semibold, fontSize: 13, color: kpiInk.textSecondary },
  maturityNote: { fontFamily: font.regular, fontSize: 13, color: kpiInk.textSecondary },
  listCard: { paddingHorizontal: 8, paddingTop: 10, paddingBottom: 6, gap: space.xs },
  all: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary, paddingVertical: 12, paddingHorizontal: 4 },
  day: { fontFamily: font.semibold, fontSize: 12.5, color: color.textSecondary, paddingHorizontal: 10, paddingTop: space.md, paddingBottom: 2 },
});
