import { Link } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { investmentSummary, investmentValueSeries, isInvestmentAccount, paidOn } from '@/domain/ledger/investments';
import type { LedgerAccount, Movement } from '@/domain/ledger/ledger';
import { currencyDecimals, moneyFromMinorUnits } from '@/domain/ledger/money';
import { accountAppearance, lookups, movementVisual } from '@/features/insights/rows';
import type { Lookups } from '@/features/insights/rows';
import { accountBalanceHistory } from '@/features/local-ledger/account-balance-history';
import { AccountEditor } from '@/features/local-ledger/account-editor';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today } from '@/features/local-ledger/presentation';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import {
  ActionButton, Amount, Button, Card, CardHeader, ConfirmDialog, EmptyState, IconBadge, IconButton, ListRow, PageHeader, Screen, useLayout,
} from '@/ui/components';
import { dayLabel, formatAmount, formatCompact, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import { color, font, kpiGradients, radius, space, type, withAlpha } from '@/ui/theme';

import { BalanceChart, balancePeriods, type BalancePeriod } from './balance-chart';
import { BalanceSheet } from './balance-sheet';
import { percentLabel, remainingLabel } from './investment-format';
import { accountKind, kindLabels } from './totals';
import { ValuationSheet } from './valuation-sheet';

type DetailProps = {
  account: LedgerAccount;
  snapshot: LedgerSnapshot;
  archive: LedgerArchive;
  refresh: () => Promise<void>;
  openBalance?: boolean;
};

/** Account detail as a page (iPhone): back, balance, round actions, chart and movements. */
export function AccountDetail({ back, ...props }: DetailProps & { back: () => void }) {
  const { account } = props;
  const detail = useAccountDetail(props);
  return (
    <Screen tabBar={false}>
      <PageHeader title={account.name} subtitle={detail.subtitle} back={back} />
      {detail.hero('center')}
      {detail.actions}
      {detail.chart}
      {detail.extras}
      {detail.list}
      {detail.footer}
      {detail.overlays}
    </Screen>
  );
}

/** Account detail inside the desktop panel over the veiled list of Conti. */
export function AccountPanel({ close, ...props }: DetailProps & { close: () => void }) {
  const { t } = useLanguage();
  const { account } = props;
  const look = accountAppearance(account);
  const detail = useAccountDetail(props);
  return (
    <>
      <View style={styles.panelHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexShrink: 1 }}>
          <IconBadge icon={look.icon} tint={look.color} size={40} />
          <View style={{ flexShrink: 1 }}>
            <Text accessibilityRole="header" numberOfLines={1} style={type.heading}>{account.name}</Text>
            <Text numberOfLines={1} style={type.caption}>{detail.subtitle}</Text>
          </View>
        </View>
        <IconButton icon="close" label={t('Chiudi')} onPress={close} />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.panelBody}>
        {detail.hero('start')}
        {detail.actions}
        {detail.chart}
        {detail.extras}
        {detail.list}
        {detail.footer}
      </ScrollView>
      {detail.overlays}
    </>
  );
}

function useAccountDetail({ account, snapshot, archive, refresh, openBalance }: DetailProps) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const [editing, setEditing] = useState(false);
  const [balancing, setBalancing] = useState(!!openBalance);
  const [valuing, setValuing] = useState(false);
  const investment = isInvestmentAccount(account);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [period, setPeriod] = useState<BalancePeriod>('1M');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const look = accountAppearance(account);
  const balance = snapshot.balances.get(account.id) ?? moneyFromMinorUnits(0, account.currency);
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const entries = useMemo(() => snapshot.entries
    .filter(({ movement }) => movement.type === 'transfer'
      ? movement.fromAccountId === account.id || movement.toAccountId === account.id
      : movement.accountId === account.id)
    .sort((a, b) => b.movement.date.localeCompare(a.movement.date)), [snapshot.entries, account.id]);

  const end = today();
  const days = balancePeriods.find(item => item.key === period)!.days;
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
  const cash = others.find(item => item.kind === 'cash');
  const transfer = (params: { from?: string; to?: string }) => ({
    pathname: '/movement' as const, params: { kind: 'transfer', origin: 'account', ...params },
  });

  // "nel totale" is already said above the balance ("Saldo · conta nel totale"): the subtitle does not repeat it.
  const subtitle = [t(kindLabels[accountKind(account)]), account.currency, ...(account.archived ? [t('Archiviato')] : [])].join(' · ');

  const tone = sinceMonthStart > 0 ? color.positive : sinceMonthStart < 0 ? color.negative : color.textSecondary;
  const money = (minorUnits: number) => moneyFromMinorUnits(minorUnits, account.currency);
  const gainTone = summary && summary.gain > 0 ? color.positive : color.textSecondary;
  const investmentHero = (align: 'center' | 'start') => summary && (
    <View style={[styles.hero, { alignItems: align === 'center' ? 'center' : 'flex-start' }]}>
      {align === 'center' && <IconBadge icon={look.icon} tint={look.color} size={44} />}
      <Text style={type.label}>{t('Valore oggi')}</Text>
      <Amount value={money(summary.value)} size={46} style={align === 'center' ? { textAlign: 'center' } : undefined} />
      <Text style={type.caption}>
        {t('Versato')} <Text style={{ fontFamily: font.medium, color: color.text }}>{formatAmount(money(summary.paid), language)}</Text>
        {summary.valuedOn ? ` · ${t('valore del {0}', shortDate(summary.valuedOn, language))}` : ` · ${t('conta quanto hai versato')}`}
      </Text>
      <View style={[styles.pill, { backgroundColor: withAlpha(gainTone, 0.14) }]}>
        <Icon name={summary.gain >= 0 ? 'arrowUp' : 'arrowDown'} size={12} tint={gainTone} />
        <Text style={[styles.pillText, { color: gainTone }]}>
          {formatAmount(money(summary.gain), language, true)}{summary.gainBasisPoints === null ? '' : ` · ${percentLabel(summary.gainBasisPoints, language)}`} {t('lordo')}
        </Text>
      </View>
    </View>
  );
  const hero = (align: 'center' | 'start') => investment ? investmentHero(align) : (
    <View style={[styles.hero, { alignItems: align === 'center' ? 'center' : 'flex-start' }]}>
      {align === 'center' && <IconBadge icon={look.icon} tint={look.color} size={44} />}
      <Text style={type.label}>{t(account.includeInTotal === 0 ? 'Saldo · fuori dal totale' : 'Saldo · conta nel totale')}</Text>
      <Amount value={balance} size={46} tone={balance.minorUnits < 0 ? 'negative' : undefined} style={align === 'center' ? { textAlign: 'center' } : undefined} />
      <View style={[styles.pill, { backgroundColor: withAlpha(tone, 0.14) }]}>
        {sinceMonthStart !== 0 && <Icon name={sinceMonthStart > 0 ? 'arrowUp' : 'arrowDown'} size={12} tint={tone} />}
        <Text style={[styles.pillText, { color: tone }]}>
          {t('{0} questo mese', formatAmount(moneyFromMinorUnits(sinceMonthStart, account.currency), language, true))}
        </Text>
      </View>
    </View>
  );

  const values = history.map(point => point.value);
  const scale = 10 ** currencyDecimals[account.currency];
  const chart = (
    <Card>
      <BalanceChart values={values} period={period} onPeriod={setPeriod} tint={look.color} height={desktop ? 128 : 112}
        high={values.length ? formatCompact(Math.max(...values) / scale, language, 0) : undefined}
        low={values.length ? formatCompact(Math.min(...values) / scale, language, 0) : undefined}
        from={history[0] ? shortDate(history[0].date, language) : undefined} to={t('Oggi')} />
    </Card>
  );

  const disabledTransfer = !others.length || account.archived;
  const investmentActions = (
    <View style={styles.actions}>
      <View style={styles.action}><ActionButton icon="arrowDown" label={t('Versa')} disabled={disabledTransfer} href={transfer({ from: preferredSource?.id, to: account.id })} /></View>
      <View style={styles.action}><ActionButton icon="arrowUp" label={t('Preleva')} disabled={disabledTransfer} href={transfer({ from: account.id, to: preferredSource?.id })} /></View>
      <View style={styles.action}><ActionButton icon="chartUp" label={t('Aggiorna valore')} disabled={account.archived} onPress={() => setValuing(true)} /></View>
      <View style={styles.action}><ActionButton icon="edit" label={t('Modifica')} onPress={() => setEditing(true)} /></View>
      <View style={styles.action}><ActionButton icon="star" label={t('Preferito')} active={!!account.favorite} disabled={busy}
        onPress={() => void update(() => archive.setAccountFavorite(account.id, !account.favorite))} /></View>
    </View>
  );
  const actions = investment ? investmentActions : (
    <View style={styles.actions}>
      <View style={styles.action}><ActionButton icon="arrowDown" label={t('Ricarica')} disabled={disabledTransfer} href={transfer({ from: preferredSource?.id, to: account.id })} /></View>
      <View style={styles.action}><ActionButton icon="arrowUp" label={t('Preleva')} disabled={disabledTransfer} href={transfer({ from: account.id, to: cash?.id })} /></View>
      <View style={styles.action}><ActionButton icon="transfer" label={t('Trasferisci')} disabled={disabledTransfer} href={transfer({ from: account.id })} /></View>
      <View style={styles.action}><ActionButton icon="balance" label={t('Bilancio')} onPress={() => setBalancing(true)} /></View>
      <View style={styles.action}><ActionButton icon="edit" label={t('Modifica')} onPress={() => setEditing(true)} /></View>
      <View style={styles.action}><ActionButton icon="star" label={t('Preferito')} active={!!account.favorite} disabled={busy}
        onPress={() => void update(() => archive.setAccountFavorite(account.id, !account.favorite))} /></View>
    </View>
  );

  const maturity = summary?.maturity;
  const valuations = snapshot.valuations.filter(item => item.account_id === account.id).sort((a, b) => b.date.localeCompare(a.date));
  const extras = investment && summary ? (
    <View style={{ gap: space.lg }}>
      {maturity && (maturity.date || maturity.amount !== null) && (
        <View style={styles.maturity}>
          <Text style={styles.maturityLabel}>{t('A scadenza')}{maturity.date ? ` · ${shortDate(maturity.date, language)}` : ''}</Text>
          {maturity.amount !== null && <Amount value={money(maturity.amount)} size={30} dim={false} style={{ color: '#FFFFFF' }} />}
          {maturity.remaining && <Text style={styles.maturityNote}>{maturity.remaining.past ? t('scaduto') : t('tra {0}', remainingLabel(maturity.remaining, t))}</Text>}
          {maturity.gain !== null && (
            <Text style={styles.maturityNote}>{t('Guadagno previsto {0} sul versato, lordo', formatAmount(money(maturity.gain), language, true))}</Text>
          )}
          <Text style={styles.maturityNote}>{t('Una tua previsione: non entra in nessun totale.')}</Text>
        </View>
      )}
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
                <IconButton icon="close" label={t('Elimina il valore del {0}', shortDate(item.date, language))} disabled={busy}
                  onPress={() => void update(() => archive.deleteValuation(account.id, item.date))} />
              </View>
            )} />
        ))}
      </Card>
    </View>
  ) : null;

  const shown = entries.slice(0, desktop ? 20 : 8);
  const list = (
    <Card style={styles.listCard}>
      <View style={{ paddingHorizontal: space.sm }}>
        <CardHeader title={t(investment ? 'Versamenti e prelievi' : 'Ultimi movimenti')} right={(
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            {entries.length > 0 && <Link href={{ pathname: '/movements', params: { account: account.id } }} style={styles.all}>{t('Vedi tutti')}</Link>}
            {!account.archived && <IconButton icon="plus" label={t('Aggiungi movimento')}
              href={{ pathname: '/movement', params: { account: account.id, origin: 'account' } }} />}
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

  const footer = (
    <View style={{ gap: space.sm }}>
      {!!error && <Text accessibilityRole="alert" style={{ color: color.negative, fontFamily: font.regular, textAlign: 'center' }}>{error}</Text>}
      {account.archived
        ? <Button label={t('Riattiva conto')} icon="inbox" variant="secondary" disabled={busy} onPress={() => void update(() => archive.setAccountArchived(account.id, false))} />
        : <Button label={t('Archivia conto')} icon="inbox" variant="danger" disabled={busy} onPress={() => setConfirmArchive(true)} />}
    </View>
  );

  const overlays = (
    <>
      <BalanceSheet visible={balancing} onClose={() => setBalancing(false)} account={account} snapshot={snapshot} archive={archive}
        onDone={async () => { setBalancing(false); await refresh(); }} />
      {valuing && <ValuationSheet account={account} snapshot={snapshot} archive={archive} onClose={() => setValuing(false)}
        onSaved={async () => { await refresh(); setValuing(false); }} />}
      {editing && <AccountEditor account={account} snapshot={snapshot} archive={archive} desktop={desktop}
        close={() => setEditing(false)} saved={async () => { await refresh(); setEditing(false); }} />}
      <ConfirmDialog visible={confirmArchive} onClose={() => setConfirmArchive(false)} icon="inbox" busy={busy}
        title={t('Archiviare {0}?', account.name)} confirmLabel={t('Archivia')}
        body={t('Il conto esce dalle liste e dal saldo totale. I movimenti restano e puoi riattivarlo quando vuoi.')}
        onConfirm={() => { setConfirmArchive(false); void update(() => archive.setAccountArchived(account.id, true)); }} />
    </>
  );

  return { subtitle, hero, actions, chart, extras, list, footer, overlays };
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
    subtitle = visual.category && movement.note?.trim() ? visual.category.name : undefined;
    right = <Amount value={value} signed tone={value.minorUnits > 0 ? 'positive' : undefined} />;
  }
  return (
    <ListRow flat icon={visual.icon} tint={visual.tint} title={visual.title} subtitle={subtitle} right={right}
      href={editable ? { pathname: '/movement', params: { id: movement.id } } : undefined} />
  );
}

const styles = StyleSheet.create({
  maturity: { gap: 4, padding: space.lg, borderRadius: radius.card, backgroundColor: kpiGradients.invest[1] },
  maturityLabel: { fontFamily: font.semibold, fontSize: 13, color: 'rgba(255,255,255,0.82)' },
  maturityNote: { fontFamily: font.regular, fontSize: 13, color: 'rgba(255,255,255,0.82)' },
  hero: { gap: 6, paddingVertical: space.xs },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, paddingHorizontal: 9, borderRadius: radius.pill, marginTop: 2 },
  pillText: { fontFamily: font.semibold, fontSize: 12 },
  actions: { flexDirection: 'row', justifyContent: 'space-between' },
  action: { flex: 1, alignItems: 'center' },
  listCard: { paddingHorizontal: 8, paddingTop: 10, paddingBottom: 6, gap: space.xs },
  all: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary, paddingVertical: 12, paddingHorizontal: 4 },
  day: { fontFamily: font.semibold, fontSize: 12.5, color: color.textSecondary, paddingHorizontal: 10, paddingTop: space.md, paddingBottom: 2 },
  panelHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, paddingHorizontal: space.xl,
    paddingTop: space.xl, paddingBottom: space.md },
  panelBody: { paddingHorizontal: space.xl, paddingBottom: space.xxxl, gap: space.lg },
});
